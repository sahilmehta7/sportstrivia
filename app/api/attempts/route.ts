import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/auth-helpers";
import { handleError, successResponse, NotFoundError, BadRequestError } from "@/lib/errors";
import { z } from "zod";
import { getTopicIdsWithDescendants } from "@/lib/services/topic.service";
import { draftLifetime } from "@/lib/quiz-draft";
import { checkAttemptLimit, getAttemptWindowStart } from "@/lib/services/attempt-limit.service";
import { quizAvailability } from "@/lib/quiz-availability";
import { shuffleArray } from "@/lib/utils";

const startAttemptSchema = z.object({
  resumeAttemptId: z.string().cuid().optional(),
  quizId: z.string().cuid(),
  isPracticeMode: z.boolean().optional().default(false),
});

const attemptInclude = {
  quiz: {
    select: {
      title: true,
      slug: true,
      duration: true,
      timePerQuestion: true,
      passingScore: true,
      showHints: true,
      negativeMarkingEnabled: true,
      penaltyPercentage: true,
      bonusPointsPerSecond: true,
      timeBonusEnabled: true,
    },
  },
} as const;

// Start or resume a quiz attempt
export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth();

    const body = await request.json();
    const { quizId, isPracticeMode, resumeAttemptId } = startAttemptSchema.parse(body);

    // Get quiz with questions
    const quiz = (await prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        questionPool: {
          select: {
            questionId: true,
            order: true,
          },
          orderBy: { order: "asc" },
        },
        topicConfigs: true,
      },
    })) as any;

    const isGridMode = quiz?.playMode === "GRID_3X3";

    if (!quiz) {
      throw new NotFoundError("Quiz not found");
    }

    const now = new Date();
    switch (quizAvailability(quiz, now)) {
      case "unpublished": throw new BadRequestError("Quiz is not available");
      case "upcoming": throw new BadRequestError("Quiz has not started yet");
      case "expired": throw new BadRequestError("Quiz has ended");
    }

    if (resumeAttemptId && (isGridMode || isPracticeMode)) {
      throw new BadRequestError("This mode cannot be resumed");
    }
    const existing = resumeAttemptId ? await prisma.quizAttempt.findFirst({
      where: { id: resumeAttemptId, quizId, userId: user.id, isPracticeMode: false },
      include: attemptInclude,
    }) : null;
    if (resumeAttemptId && !existing) throw new NotFoundError("Attempt not found");
    if (existing) {
      if (existing.completedAt) return successResponse({ completed: true }, 409);
      const windowStart = getAttemptWindowStart(quiz.attemptResetPeriod, now);
      if (now.getTime() - existing.startedAt.getTime() >= draftLifetime ||
          (quiz.maxAttemptsPerUser && windowStart && existing.startedAt < windowStart)) {
        return successResponse({ expired: true }, 410);
      }
    }

    let selectedQuestionIds: string[] = [];

    if (existing) {
      selectedQuestionIds = existing.selectedQuestionIds;
    } else if (quiz.questionSelectionMode === "FIXED") {
      // Use all questions in order
      selectedQuestionIds = quiz.questionPool.map((qp: any) => qp.questionId);
    } else if (quiz.questionSelectionMode === "TOPIC_RANDOM") {
      const questionsByTopic = await Promise.all(
        quiz.topicConfigs.map(async (config: any) => {
          const topicIds = await getTopicIdsWithDescendants(config.topicId);

          const allQuestions = await prisma.question.findMany({
            where: {
              topicId: { in: topicIds },
              difficulty: config.difficulty,
            },
            select: { id: true },
          });

          return shuffleArray(allQuestions).slice(0, config.questionCount);
        })
      );

      selectedQuestionIds = questionsByTopic.flat().map((question) => question.id);
    } else if (quiz.questionSelectionMode === "POOL_RANDOM") {
      const poolSize = quiz.questionPool.length;
      const selectCount = quiz.questionCount || poolSize;

      selectedQuestionIds = shuffleArray(quiz.questionPool)
        .slice(0, selectCount)
        .map((poolItem: any) => poolItem.questionId);
    }

    selectedQuestionIds = [...new Set(selectedQuestionIds)];

    // Randomize question order if configured
    if (!existing && quiz.randomizeQuestionOrder) {
      selectedQuestionIds = shuffleArray(selectedQuestionIds as string[]);
    }

    if (selectedQuestionIds.length === 0) {
      throw new BadRequestError("Quiz has no questions available");
    }

    // Use transaction to ensure atomicity of attempt creation and question fetching
    const { attempt, questionRecords, attemptLimitMetadata } = await prisma.$transaction(async (tx) => {
      // Competitive starts for a user must count and insert serially across all instances.
      if (!existing && !isPracticeMode) {
        const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${user.id} FOR NO KEY UPDATE`;
        if (!rows.length) throw new NotFoundError("User not found");
      }
      const startedAt = new Date();
      switch (quizAvailability(quiz, startedAt)) {
        case "unpublished": throw new BadRequestError("Quiz is not available");
        case "upcoming": throw new BadRequestError("Quiz has not started yet");
        case "expired": throw new BadRequestError("Quiz has ended");
      }
      const attemptLimitResult = existing ? null : await checkAttemptLimit(tx, {
        userId: user.id, quiz, isPracticeMode, referenceDate: startedAt,
      });
      const attemptLimitMetadata = attemptLimitResult ? {
        max: attemptLimitResult.max,
        remaining: Math.max(attemptLimitResult.remainingBeforeStart - 1, 0),
        period: attemptLimitResult.period,
        resetAt: attemptLimitResult.resetAt?.toISOString() ?? null,
      } : null;

      // Create quiz attempt
      const attemptResult = existing ?? (await tx.quizAttempt.create({
        data: {
          userId: user.id,
          quizId: quiz.id,
          selectedQuestionIds,
          startedAt,
          totalQuestions: selectedQuestionIds.length,
          isPracticeMode,
        },
        include: attemptInclude,
      })) as any;

      const questionResults = await tx.question.findMany({
        where: {
          id: {
            in: selectedQuestionIds,
          },
        },
        include: {
          answers: {
            select: {
              id: true,
              answerText: true,
              answerImageUrl: true,
              answerVideoUrl: true,
              answerAudioUrl: true,
              isCorrect: true,
            },
            orderBy: {
              displayOrder: "asc",
            },
          },
        },
      });

      if (questionResults.length !== selectedQuestionIds.length) {
        throw new BadRequestError("Quiz questions have changed. Please try again.");
      }
      return { attempt: attemptResult, questionRecords: questionResults, attemptLimitMetadata };
    }, { isolationLevel: "ReadCommitted", timeout: 20_000 });

    const questionMap = new Map((questionRecords as any[]).map((record) => [record.id, record]));

    const serializedQuestions = selectedQuestionIds
      .map((questionId, index) => {
        const question = questionMap.get(questionId);
        if (!question) {
          return null;
        }

        const answers = (question as any).answers.map((answer: any) => ({
          id: answer.id,
          answerText: answer.answerText,
          answerImageUrl: answer.answerImageUrl,
          answerVideoUrl: answer.answerVideoUrl,
          answerAudioUrl: answer.answerAudioUrl,
        }));

        const randomizedAnswers = isGridMode ? [] : shuffleArray(answers);

        return {
          order: index,
          id: question.id,
          questionText: question.questionText,
          questionImageUrl: question.questionImageUrl,
          questionVideoUrl: question.questionVideoUrl,
          questionAudioUrl: question.questionAudioUrl,
          hint: question.hint,
          timeLimit: question.timeLimit,
          answers: randomizedAnswers,
        };
      })
      .filter((question): question is NonNullable<typeof question> => question !== null);

    return successResponse({
      attempt: {
        id: attempt.id,
        quizId: attempt.quizId,
        startedAt: attempt.startedAt,
        totalQuestions: attempt.totalQuestions,
        isPracticeMode: attempt.isPracticeMode,
      },
      quiz: attempt.quiz,
      totalQuestions: attempt.totalQuestions,
      attemptLimit: attemptLimitMetadata,
      questions: serializedQuestions,
      // Grid-specific data
      ...(isGridMode && {
        playMode: "GRID_3X3",
        playConfig: quiz!.playConfig,
      }),
    }, existing ? 200 : 201);
  } catch (error) {
    return handleError(error);
  }
}
