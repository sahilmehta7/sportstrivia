import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth-helpers";
import { questionUpdateSchema } from "@/lib/validations/question.schema";
import { handleError, successResponse, BadRequestError, ConflictError, NotFoundError } from "@/lib/errors";

// GET /api/admin/questions/[id] - Get single question
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await params;

    const question = await prisma.question.findUnique({
      where: { id },
      include: {
        topic: true,
        answers: {
          orderBy: { displayOrder: "asc" },
        },
        quizPools: {
          include: {
            quiz: {
              select: {
                id: true,
                title: true,
                slug: true,
              },
            },
          },
        },
      },
    });

    if (!question) {
      throw new NotFoundError("Question not found");
    }

    return successResponse(question);
  } catch (error) {
    return handleError(error);
  }
}

// PUT /api/admin/questions/[id] - Update question
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await params;

    const body = await request.json();
    const validatedData = questionUpdateSchema.parse(body);

    const question = await prisma.$transaction(async (tx) => {
      // Serialize edits before comparing the submitted IDs with the current choices.
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Question" WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) throw new NotFoundError("Question not found");

      // Update question
      await tx.question.update({
        where: { id },
        data: {
          type: validatedData.type,
          topicId: validatedData.topicId,
          difficulty: validatedData.difficulty,
          questionText: validatedData.questionText,
          questionImageUrl: validatedData.questionImageUrl,
          questionVideoUrl: validatedData.questionVideoUrl,
          questionAudioUrl: validatedData.questionAudioUrl,
          hint: validatedData.hint,
          explanation: validatedData.explanation,
          explanationImageUrl: validatedData.explanationImageUrl,
          explanationVideoUrl: validatedData.explanationVideoUrl,
          randomizeAnswerOrder: validatedData.randomizeAnswerOrder,
          timeLimit: validatedData.timeLimit,
        },
      });

      // Update answers if provided
      if (validatedData.answers) {
        const current = await tx.answer.findMany({ where: { questionId: id }, select: { id: true } });
        const removed = new Set(current.map(answer => answer.id));
        for (const answer of validatedData.answers) {
          if (answer.id && !removed.delete(answer.id)) {
            throw new BadRequestError("An answer no longer belongs to this question. Reload and try again.");
          }
        }
        if (removed.size) {
          const deleted = await tx.answer.deleteMany({
            where: { questionId: id, id: { in: [...removed] }, userAnswers: { none: {} } },
          });
          if (deleted.count !== removed.size) {
            throw new ConflictError("A player has used this answer. Keep it or create a new question.");
          }
        }
        for (const { id: answerId, ...data } of validatedData.answers) {
          if (answerId) {
            await tx.answer.update({ where: { id: answerId, questionId: id }, data });
          } else {
            await tx.answer.create({ data: { ...data, questionId: id } });
          }
        }
      }

      // Return updated question with answers
      return await tx.question.findUnique({
        where: { id },
        include: {
          topic: true,
          answers: {
            orderBy: { displayOrder: "asc" },
          },
        },
      });
    });

    return successResponse(question);
  } catch (error) {
    return handleError(error);
  }
}

// DELETE /api/admin/questions/[id] - Delete question
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await params;

    const question = await prisma.question.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            quizPools: true,
            userAnswers: true,
          },
        },
      },
    });

    if (!question) {
      throw new NotFoundError("Question not found");
    }

    // Check if question is used in any quizzes
    if (question._count.quizPools > 0) {
      return successResponse(
        {
          message: `Cannot delete question. It is used in ${question._count.quizPools} quiz(es).`,
          canDelete: false,
        },
        400
      );
    }

    // Delete question (answers will be cascade deleted)
    await prisma.question.delete({
      where: { id },
    });

    return successResponse({ message: "Question deleted successfully" });
  } catch (error) {
    return handleError(error);
  }
}
