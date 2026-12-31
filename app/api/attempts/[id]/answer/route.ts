import { NextRequest } from "next/server";
import { classifyChoice, countPersistedAnswer, withAttemptWrite } from "@/lib/services/attempt-writes.service";
import { requireAuth } from "@/lib/auth-helpers";
import { handleError, successResponse, NotFoundError, BadRequestError, UnauthorizedError } from "@/lib/errors";
import { z } from "zod";

const submitAnswerSchema = z.object({
  questionId: z.string().cuid(),
  answerId: z.string().cuid().nullable(),
  timeSpent: z.number().int().min(0).max(3600),
});

// PUT /api/attempts/[id]/answer - Submit an answer
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;

    const body = await request.json();
    const { questionId, answerId, timeSpent } = submitAnswerSchema.parse(body);

    return await withAttemptWrite(id, async (tx) => {
      // Get attempt
      const attempt = await tx.quizAttempt.findUnique({
        where: { id },
        include: {
          quiz: true,
        },
      });

      if (!attempt) {
        throw new NotFoundError("Quiz attempt not found");
      }

      // Verify ownership
      if (attempt.userId !== user.id) {
        throw new UnauthorizedError();
      }

      // Check if attempt is already completed
      if (attempt.completedAt) {
        throw new BadRequestError("Quiz attempt already completed");
      }

      if (attempt.quiz.playMode === "GRID_3X3") {
        throw new BadRequestError("Use the text-answer endpoint for grid quizzes");
      }

      if (!attempt.selectedQuestionIds.includes(questionId)) {
        throw new BadRequestError("Question not part of this quiz attempt");
      }

      // Check if answer already exists for this question. Treat retries as idempotent success.
      const existingAnswer = await tx.userAnswer.findUnique({
        where: {
          attemptId_questionId: {
            attemptId: id,
            questionId,
          },
        },
      });

      if (existingAnswer) {
        return successResponse({
          questionId,
          isCorrect: existingAnswer.isCorrect,
          wasSkipped: existingAnswer.wasSkipped,
          alreadySubmitted: true,
          message: existingAnswer.wasSkipped
            ? "Question skipped"
            : existingAnswer.isCorrect
              ? "Correct answer!"
              : "Incorrect answer",
        });
      }

      // Get the correct answer
      const question = await tx.question.findUnique({
        where: { id: questionId },
        include: {
          answers: true,
        },
      });

      if (!question) {
        throw new NotFoundError("Question not found");
      }

      const { isCorrect, wasSkipped } = classifyChoice(answerId, question.answers);
      await tx.userAnswer.create({
        data: { attemptId: id, questionId, answerId, isCorrect, wasSkipped, timeSpent },
      });
      await countPersistedAnswer(tx, questionId, isCorrect);

      return successResponse({
        questionId,
        isCorrect,
        wasSkipped,
        alreadySubmitted: false,
        message: wasSkipped
          ? "Question skipped"
          : isCorrect
          ? "Correct answer!"
          : "Incorrect answer",
      });
    });
  } catch (error) {
    return handleError(error);
  }
}
