import { NextRequest } from "next/server";
import { countPersistedAnswer, lockQuestion, withAttemptWrite } from "@/lib/services/attempt-writes.service";
import { requireAuth } from "@/lib/auth-helpers";
import {
    handleError,
    successResponse,
    NotFoundError,
    BadRequestError,
    UnauthorizedError,
} from "@/lib/errors";
import { z } from "zod";
import { normalizeAnswer, findBestMatch } from "@/lib/grid/fuzzy-match";
import { computeGridCellScore, getGridScoringConfig } from "@/lib/grid/grid-scoring";

const submitTextAnswerSchema = z.object({
    questionId: z.string().cuid(),
    textAnswer: z.string().min(1).max(200),
    timeSpent: z.number().int().min(0).max(3600),
});

/**
 * POST /api/attempts/[id]/answers/text
 *
 * Submit a typed text answer for a grid cell.
 * Server-side fuzzy matching against accepted answers.
 * Returns immediate feedback with rarity scoring.
 */
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        // Parallelize independent operations
        const [user, { id: attemptId }, body] = await Promise.all([
            requireAuth(),
            params,
            request.json(),
        ]);

        const { questionId, textAnswer, timeSpent } = submitTextAnswerSchema.parse(body);

        return await withAttemptWrite(attemptId, async (tx) => {
            // Load attempt with quiz config
            const attempt = await tx.quizAttempt.findUnique({
                where: { id: attemptId },
                include: {
                    quiz: {
                        select: {
                            id: true,
                            playMode: true,
                            playConfig: true,
                        },
                    },
                },
            });

            if (!attempt) {
                throw new NotFoundError("Quiz attempt not found");
            }

            if (attempt.userId !== user.id) {
                throw new UnauthorizedError();
            }

            if (attempt.completedAt) {
                throw new BadRequestError("Quiz attempt already completed");
            }

            if (attempt.quiz.playMode !== "GRID_3X3") {
                throw new BadRequestError("This endpoint is only for grid quizzes");
            }

            if (!attempt.selectedQuestionIds.includes(questionId)) {
                throw new BadRequestError("Question not part of this quiz attempt");
            }

            // Check for existing answer (idempotent)
            const existingAnswer = await tx.userAnswer.findUnique({
                where: {
                    attemptId_questionId: {
                        attemptId,
                        questionId,
                    },
                },
            });

            if (existingAnswer) {
                return successResponse({
                    questionId,
                    isCorrect: existingAnswer.isCorrect,
                    textAnswer: existingAnswer.textAnswer,
                    alreadySubmitted: true,
                    basePoints: existingAnswer.basePoints,
                    rarityBonus: existingAnswer.totalPoints - existingAnswer.basePoints,
                    totalPoints: existingAnswer.totalPoints,
                });
            }

            await lockQuestion(tx, questionId);

            // Load accepted answers for this question
            const question = await tx.question.findUnique({
                where: { id: questionId },
                include: {
                    answers: {
                        where: { isCorrect: true },
                        select: { id: true, answerText: true },
                    },
                },
            });

            if (!question) {
                throw new NotFoundError("Question not found");
            }

            // Parse grid scoring config
            const gridConfig = getGridScoringConfig(attempt.quiz.playConfig);

            // Fuzzy match against accepted answers
            const acceptedAnswers = question.answers.map((a) => ({
                id: a.id,
                text: a.answerText,
            }));

            const matchResult = findBestMatch(
                textAnswer,
                acceptedAnswers,
                gridConfig.fuzzyThreshold,
                gridConfig.minLength
            );

            const isCorrect = matchResult.matched;
            const matchedAnswerId = matchResult.matched ? matchResult.answerId : null;
            const matchedAnswerText = matchResult.matched ? matchResult.answerText : null;

            // Compute scoring for correct answers
            let basePoints = 0;
            let rarityBonus = 0;
            let totalPoints = 0;
            let rarity = 0;
            let pickedByPercent = 0;

            if (isCorrect) {
                const normalizedText = normalizeAnswer(matchedAnswerText!);

                // Get rarity stats from the database
                const [answerStat, allStats] = await Promise.all([
                    tx.questionAnswerStat.findUnique({
                        where: {
                            questionId_normalizedAnswer: {
                                questionId,
                                normalizedAnswer: normalizedText,
                            },
                        },
                    }),
                    tx.questionAnswerStat.aggregate({
                        where: { questionId },
                        _sum: { correctCount: true },
                    }),
                ]);

                const answerCorrectCount = (answerStat?.correctCount ?? 0);
                const totalCorrect = (allStats._sum.correctCount ?? 0);
                const K = acceptedAnswers.length || 10;

                const scoreResult = computeGridCellScore({
                    basePoints: gridConfig.basePointsPerCell,
                    rarityWeight: gridConfig.rarityWeight,
                    answerCorrectCount,
                    totalCorrect,
                    K,
                });

                basePoints = scoreResult.basePoints;
                rarityBonus = scoreResult.rarityBonus;
                totalPoints = scoreResult.totalPoints;
                rarity = scoreResult.rarity;
                pickedByPercent = scoreResult.pickedByPercent;

                // Upsert the answer stat atomically
                await tx.questionAnswerStat.upsert({
                    where: {
                        questionId_normalizedAnswer: {
                            questionId,
                            normalizedAnswer: normalizedText,
                        },
                    },
                    update: {
                        correctCount: { increment: 1 },
                    },
                    create: {
                        questionId,
                        normalizedAnswer: normalizedText,
                        correctCount: 1,
                    },
                });
            }

            await tx.userAnswer.create({
                data: {
                    attemptId, questionId, answerId: matchedAnswerId, isCorrect,
                    wasSkipped: false, timeSpent, textAnswer, basePoints, totalPoints,
                },
            });
            await countPersistedAnswer(tx, questionId, isCorrect);

            return successResponse({
                questionId,
                isCorrect,
                alreadySubmitted: false,
                textAnswer,
                matchedAnswerId,
                matchedAnswerText,
                rarity,
                pickedByPercent,
                basePoints,
                rarityBonus,
                totalPoints,
            });
        });
    } catch (error) {
        return handleError(error);
    }
}
