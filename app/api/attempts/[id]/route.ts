import { NextRequest, after } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/auth-helpers";
import { handleError, successResponse, NotFoundError, UnauthorizedError, ForbiddenError } from "@/lib/errors";
import { applyCompletionCore } from "@/lib/services/completion-core.service";
import { computeQuizScale } from "@/lib/scoring/computeQuizScale";
import { computeQuestionScore } from "@/lib/scoring/computeQuestionScore";
import type { Prisma } from "@prisma/client";
import { checkAndAwardBadges } from "@/lib/services/badge.service";
import { recomputeUserProgress } from "@/lib/services/gamification.service";
import { createNotification } from "@/lib/services/notification.service";
import { touchCollectionProgressOnQuizCompletion } from "@/lib/services/collection.service";
import { z } from "zod";
import { classifyChoice, countPersistedAnswer, withAttemptWrite } from "@/lib/services/attempt-writes.service";
import { normalizeAnswer } from "@/lib/grid/fuzzy-match";

const quizSelection = {
    id: true,
    title: true,
    slug: true,
    passingScore: true,
    completionBonus: true,
    timePerQuestion: true,
    sport: true,
    playMode: true,
    playConfig: true,
    topicConfigs: {
        select: {
            topicId: true
        }
    }
} as const;

const userAnswerSelection = {
    include: {
        question: {
            select: {
                id: true,
                questionText: true,
                explanation: true,
                explanationImageUrl: true,
                explanationVideoUrl: true,
                timeLimit: true,
                difficulty: true,
            },
        },
        answer: true,
    },
} as const;

type _AttemptWithDetails = Prisma.QuizAttemptGetPayload<{
    include: {
        quiz: {
            select: typeof quizSelection;
        };
        userAnswers: typeof userAnswerSelection;
    };
}>;

const completeAttemptSchema = z.object({
    answers: z.array(z.object({
        questionId: z.string().cuid(),
        answerId: z.string().cuid().nullable(),
        timeSpent: z.number().int().min(0).max(3600),
    })).max(500).optional(),
});

// GET /api/attempts/[id] - Get attempt results
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await requireAuth();
        const { id } = await params;

        const attempt = (await prisma.quizAttempt.findUnique({
            where: { id },
            include: {
                quiz: {
                    select: {
                        id: true,
                        title: true,
                        slug: true,
                        passingScore: true,
                        answersRevealTime: true,
                        timePerQuestion: true,
                        playMode: true,
                        playConfig: true,
                    } as any,
                },
                userAnswers: {
                    include: {
                        question: {
                            select: {
                                id: true,
                                questionText: true,
                                questionImageUrl: true,
                                explanation: true,
                                explanationImageUrl: true,
                                explanationVideoUrl: true,
                                timeLimit: true,
                            },
                        },
                        answer: {
                            select: {
                                id: true,
                                answerText: true,
                                answerImageUrl: true,
                            },
                        },
                    },
                },
            },
        })) as any;

        if (!attempt) {
            throw new NotFoundError("Quiz attempt not found");
        }

        // Verify ownership
        if (attempt.userId !== user.id) {
            throw new UnauthorizedError();
        }

        // Check if answers should be revealed
        const now = new Date();
        const revealAnswers =
            attempt.completedAt &&
            (!attempt.quiz.answersRevealTime ||
                attempt.quiz.answersRevealTime <= now);

        // Get correct answers if they should be revealed
        const correctAnswersMap = new Map<string, { id: string; answerText: string; answerImageUrl: string | null }>();
        if (revealAnswers) {
            const questionIds = attempt.userAnswers.map((ua: any) => ua.questionId);
            const questions = await prisma.question.findMany({
                where: { id: { in: questionIds } },
                include: {
                    answers: {
                        where: { isCorrect: true },
                        select: {
                            id: true,
                            answerText: true,
                            answerImageUrl: true,
                        },
                    },
                },
            });

            for (const question of questions) {
                const correctAnswer = question.answers[0];
                if (correctAnswer) {
                    correctAnswersMap.set(question.id, correctAnswer);
                }
            }
        }

        // For grid mode, load rarity data and all accepted answers
        const isGridMode = attempt.quiz.playMode === "GRID_3X3";
        let gridRarityMap: Map<string, { rarity: number; pickedByPercent: number; acceptedAnswers: string[] }> = new Map();
        let statsByQuestion = new Map<string, any[]>();

        if (isGridMode && revealAnswers) {
            const questionIds = attempt.userAnswers.map((ua: any) => ua.questionId);
            const [questions, answerStats] = await Promise.all([
                prisma.question.findMany({
                    where: { id: { in: questionIds } },
                    include: {
                        answers: {
                            where: { isCorrect: true },
                            select: { answerText: true },
                        },
                    },
                }),
                (prisma as any).questionAnswerStat.findMany({
                    where: { questionId: { in: questionIds } },
                }),
            ]);

            const stats = answerStats as any[];

            // Build rarity map per question
            for (const stat of stats) {
                const existing = statsByQuestion.get(stat.questionId) ?? [];
                existing.push(stat);
                statsByQuestion.set(stat.questionId, existing);
            }

            for (const question of (questions as any[])) {
                const qStats = statsByQuestion.get(question.id) ?? [];
                const _totalCorrect = qStats.reduce((sum: number, s: any) => sum + s.correctCount, 0);
                const acceptedAnswers = question.answers.map((a: any) => a.answerText);

                gridRarityMap.set(question.id, {
                    rarity: 0,
                    pickedByPercent: 0,
                    acceptedAnswers,
                });
            }
        }

        const response = {
            attempt: {
                id: attempt.id,
                quizId: attempt.quizId,
                score: attempt.score,
                totalQuestions: attempt.totalQuestions,
                correctAnswers: attempt.correctAnswers,
                passed: attempt.passed,
                totalPoints: attempt.totalPoints,
                longestStreak: attempt.longestStreak,
                averageResponseTime: attempt.averageResponseTime,
                totalTimeSpent: attempt.totalTimeSpent,
                startedAt: attempt.startedAt,
                completedAt: attempt.completedAt,
                isPracticeMode: attempt.isPracticeMode,
            },
            quiz: attempt.quiz,
            revealAnswers,
            answers: attempt.userAnswers.map((ua: any) => ({
                questionId: ua.questionId,
                questionText: ua.question.questionText,
                questionImageUrl: ua.question.questionImageUrl,
                userAnswer: ua.answer,
                isCorrect: ua.isCorrect,
                wasSkipped: ua.wasSkipped,
                timeSpent: ua.timeSpent,
                basePoints: ua.basePoints,
                timeBonus: ua.timeBonus,
                streakBonus: ua.streakBonus,
                totalPoints: ua.totalPoints,
                timeLimit: ua.question.timeLimit ?? attempt.quiz.timePerQuestion ?? 60,
                // Grid-specific fields
                ...(isGridMode && {
                    textAnswer: ua.textAnswer,
                    gridData: (() => {
                        const qStats = statsByQuestion.get(ua.questionId) ?? [];
                        const totalCorrect = qStats.reduce((sum: number, s: any) => sum + s.correctCount, 0);
                        const acceptedAnswers = gridRarityMap.get(ua.questionId)?.acceptedAnswers ?? [];

                        // Find stat for this answer
                        const normalized = ua.textAnswer ? normalizeAnswer(ua.textAnswer) : "";
                        const stat = qStats.find((s: any) => s.normalizedAnswer === normalized);
                        const count = stat?.correctCount ?? 0;
                        const pickedByPercent = totalCorrect > 0 ? (count / totalCorrect) * 100 : 0;

                        return {
                            rarity: pickedByPercent, // Rarity score is inverse? Or just percent? Usually it's percent.
                            pickedByPercent: pickedByPercent,
                            acceptedAnswers
                        };
                    })(),
                }),
                ...(revealAnswers && {
                    correctAnswer: correctAnswersMap.get(ua.questionId),
                    explanation: ua.question.explanation,
                    explanationImageUrl: ua.question.explanationImageUrl,
                    explanationVideoUrl: ua.question.explanationVideoUrl,
                }),
            })),
            // Grid-specific metadata
            ...(isGridMode && {
                playMode: attempt.quiz.playMode,
                playConfig: attempt.quiz.playConfig,
            }),
        };

        return successResponse(response);
    } catch (error) {
        return handleError(error);
    }
}

// PATCH /api/attempts/[id] - Complete quiz attempt and calculate score
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await requireAuth();
        const { id } = await params;

        const body = await request.json().catch(() => ({}));
        const { answers: batchedAnswers } = completeAttemptSchema.parse(body);

        const outcome = await withAttemptWrite(id, async tx => {
            // Get attempt with answers
            const attempt = await tx.quizAttempt.findUnique({
                where: { id },
                include: {
                    quiz: { select: quizSelection },
                    userAnswers: userAnswerSelection,
                },
            });

            if (!attempt) {
                throw new NotFoundError("Quiz attempt not found");
            }

            // Verify ownership
            if (attempt.userId !== user.id) {
                throw new ForbiddenError("You do not have permission to complete this quiz attempt");
            }

            // Check if already completed
            if (attempt.completedAt) {
                return { replay: successResponse({
                    awardedBadges: [],
                    progression: null,
                    completionBonusAwarded: attempt.completionBonusAwarded,
                    bonusStatus: attempt.coreEffectsAppliedAt ? "APPLIED" as const : "UNKNOWN" as const,
                    attempt: {
                        id: attempt.id,
                        quizId: attempt.quizId,
                        quizSlug: attempt.quiz.slug,
                        score: attempt.score,
                        passed: attempt.passed
                    }
                }) };
            }

            // For grid quizzes, skip batch answer creation — answers are submitted per-cell via /answers/text
            const isGridCompletion = attempt.quiz.playMode === "GRID_3X3";

            if (!isGridCompletion && batchedAnswers && Array.isArray(batchedAnswers) && batchedAnswers.length > 0) {
                const validQuestions = attempt.selectedQuestionIds;
                const uniqueBatchedAnswers = new Map<string, {
                    questionId: string;
                    answerId: string | null;
                    timeSpent: number;
                }>();

                for (const answer of batchedAnswers) {
                    if (!validQuestions.includes(answer.questionId)) continue;
                    if (!uniqueBatchedAnswers.has(answer.questionId)) {
                        uniqueBatchedAnswers.set(answer.questionId, answer);
                    }
                }

                const questionIds = Array.from(uniqueBatchedAnswers.keys());

                const questions = await tx.question.findMany({
                    where: { id: { in: questionIds } },
                    include: { answers: true },
                });

                const questionMap = new Map(questions.map(q => [q.id, q]));

                const alreadyAnswered = new Set(attempt.userAnswers.map((ua) => ua.questionId));
                const answersToCreate = Array.from(uniqueBatchedAnswers.values())
                    .map(answer => {
                        const question = questionMap.get(answer.questionId);
                        if (!question || alreadyAnswered.has(answer.questionId)) return null;

                        const { isCorrect, wasSkipped } = classifyChoice(answer.answerId, question.answers);

                        return {
                            attemptId: id,
                            questionId: answer.questionId,
                            answerId: answer.answerId,
                            isCorrect,
                            wasSkipped,
                            timeSpent: answer.timeSpent,
                        };
                    })
                    .filter((data): data is NonNullable<typeof data> => data !== null);

                if (answersToCreate.length > 0) {
                    const created = await tx.userAnswer.createManyAndReturn({
                        data: answersToCreate,
                        skipDuplicates: true,
                        select: { questionId: true, isCorrect: true },
                    });
                    // Consistent lock ordering for batches from different attempts.
                    for (const answer of created.sort((a, b) => a.questionId.localeCompare(b.questionId))) {
                        await countPersistedAnswer(tx, answer.questionId, answer.isCorrect);
                    }
                }
            }

            // Refresh attempt data with newly inserted answers
            const updatedAttempt = await tx.quizAttempt.findUnique({
                where: { id },
                include: {
                    quiz: { select: quizSelection },
                    userAnswers: userAnswerSelection,
                },
            });

            if (!updatedAttempt) throw new Error("Failed to reload attempt");

            const orderedAnswersByCreatedAt = [...updatedAttempt.userAnswers].sort(
                (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
            );
            const uniqueAnswersByQuestion = new Map<string, (typeof orderedAnswersByCreatedAt)[number]>();
            for (const answer of orderedAnswersByCreatedAt) {
                if (!uniqueAnswersByQuestion.has(answer.questionId)) {
                    uniqueAnswersByQuestion.set(answer.questionId, answer);
                }
            }
            const orderedAnswers = Array.from(uniqueAnswersByQuestion.values());

            // Precompute quiz scale based on quiz completionBonus and selected questions' configuration
            const questionConfigs = orderedAnswers.map((ua) => ({
                difficulty: ua.question.difficulty,
                timeLimitSeconds: ua.question.timeLimit ?? updatedAttempt.quiz.timePerQuestion ?? 60,
            }));
            const quizScale = computeQuizScale({
                completionBonus: updatedAttempt.quiz.completionBonus ?? 0,
                questions: questionConfigs,
            });

            let totalPoints = 0;
            let totalTimeSpent = 0;
            let correctAnswers = 0;
            // Streak is not part of the new scoring; keep for backward-compatible fields
            let currentStreak = 0;
            let longestStreak = 0;

            const answerScoreData: {
                id: string;
                basePoints: number;
                timeBonus: number;
                streakBonus: number;
                totalPoints: number;
            }[] = [];

            for (let index = 0; index < orderedAnswers.length; index += 1) {
                const userAnswer = orderedAnswers[index];
                const questionConfig = questionConfigs[index];
                const questionTimeLimit = questionConfig.timeLimitSeconds ?? updatedAttempt.quiz.timePerQuestion ?? 60;

                totalTimeSpent += userAnswer.timeSpent;

                let basePoints = 0;
                let timeBonus = 0;
                let streakBonus = 0;
                let totalForQuestion = 0;

                if (userAnswer.isCorrect && !userAnswer.wasSkipped) {
                    if (isGridCompletion) {
                        basePoints = userAnswer.basePoints;
                        timeBonus = userAnswer.timeBonus;
                        streakBonus = userAnswer.streakBonus;
                        totalForQuestion = userAnswer.totalPoints;
                    } else {
                        // Standard difficulty-weighted, time-decayed points.
                        const computed = computeQuestionScore({
                            isCorrect: true,
                            responseTimeSeconds: userAnswer.timeSpent,
                            timeLimitSeconds: questionTimeLimit,
                            difficulty: userAnswer.question.difficulty,
                            quizScale,
                        });
                        timeBonus = computed;
                        totalForQuestion = computed;
                    }
                    correctAnswers += 1;
                    // Maintain legacy streak tracking for stats, not scoring
                    currentStreak += 1;
                    longestStreak = Math.max(longestStreak, currentStreak);
                } else {
                    currentStreak = 0;
                }

                totalPoints += totalForQuestion;

                answerScoreData.push({
                    id: userAnswer.id,
                    basePoints,
                    timeBonus,
                    streakBonus,
                    totalPoints: totalForQuestion,
                });
                // Analytics logging removed for production
            }

            totalPoints = Math.round(totalPoints);

            const answeredCount = orderedAnswers.length;
            const averageResponseTime =
                answeredCount > 0 ? totalTimeSpent / answeredCount : 0;

            const totalQuestions = updatedAttempt.totalQuestions || answeredCount;
            const scorePercentage =
                totalQuestions > 0 ? (correctAnswers / totalQuestions) * 100 : 0;
            const passed = scorePercentage >= updatedAttempt.quiz.passingScore;

            // Everything above and the completion write share the attempt lock.
            if (!isGridCompletion) {
                await Promise.all(answerScoreData.map(({id: answerId, ...data}) =>
                    tx.userAnswer.update({ where: { id: answerId }, data })
                ));
            }
            const core = await applyCompletionCore(tx, {
                userId: user.id, quizId: attempt.quizId, passed,
                isPracticeMode: attempt.isPracticeMode, completionBonus: updatedAttempt.quiz.completionBonus,
                basePoints: totalPoints, score: scorePercentage, averageResponseTime,
                startedAt: attempt.startedAt, answers: orderedAnswers,
            });
            const completedAttempt = await tx.quizAttempt.update({
                where: { id },
                data: {
                    score: scorePercentage, correctAnswers, passed, completedAt: core.completedAt,
                    coreEffectsAppliedAt: core.completedAt, completionBonusAwarded: core.bonus,
                    totalPoints: core.totalPoints, longestStreak, averageResponseTime, totalTimeSpent,
                },
                include: { quiz: { select: quizSelection }, userAnswers: userAnswerSelection },
            });
            return { attempt, completedAttempt, scorePercentage, core };
        });
        if ("replay" in outcome) return outcome.replay;
        const { attempt, completedAttempt, scorePercentage, core } = outcome;

        // Core rewards are committed. Derived effects and external delivery remain best-effort
        // until they have a durable replay worker; report individual failures.
        after(async () => {
            const effects = [
                { name: "badges", run: () => checkAndAwardBadges(user.id, {
                    quizId: attempt.quizId, topicId: attempt.quiz.topicConfigs[0]?.topicId,
                    sport: attempt.quiz.sport || undefined, score: scorePercentage, isPracticeMode: attempt.isPracticeMode,
                }) },
                { name: "collections", run: () => touchCollectionProgressOnQuizCompletion(user.id, attempt.quizId) },
                { name: "gamification", run: () => recomputeUserProgress(user.id) },
                { name: "streak notification", run: () => core.streakNotification ? createNotification(
                    user.id, "STREAK_UPDATED",
                    { streak: core.streakNotification.streak, longestStreak: core.streakNotification.longestStreak },
                    { push: { title: "Streak update", body: core.streakNotification.body,
                        url: "/profile/me", tag: `streak:${core.streakNotification.day}`,
                        data: { streak: core.streakNotification.streak, longestStreak: core.streakNotification.longestStreak },
                    } },
                ) : Promise.resolve(null) },
            ];
            const results = await Promise.allSettled(effects.map(effect => effect.run()));
            results.forEach((result, i) => {
                if (result.status === "rejected") console.error("[completion] Derived effect failed:", effects[i].name);
            });
        });

        return successResponse({
            awardedBadges: [],
            progression: core.progression,
            completionBonusAwarded: core.bonus,
            bonusStatus: "APPLIED" as const,
            attempt: {
                id: completedAttempt.id,
                quizId: completedAttempt.quizId,
                quizSlug: completedAttempt.quiz.slug,
                score: completedAttempt.score,
                passed: completedAttempt.passed
            }
        });
    } catch (error) {
        return handleError(error);
    }
}
