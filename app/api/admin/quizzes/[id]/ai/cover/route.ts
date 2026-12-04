import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { ConflictError, handleError, NotFoundError, successResponse } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { generateQuizCover, removeUnattachedQuizCover, storeQuizCover } from "@/lib/services/quiz-cover.service";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
    const { id } = await params;
    const quiz = await prisma.quiz.findUnique({
      where: { id }, select: { title: true, description: true, sport: true, descriptionImageUrl: true },
    });
    if (!quiz) throw new NotFoundError("Quiz not found.");
    const cover = await storeQuizCover(id, await generateQuizCover(id));
    const saved = await prisma.quiz.updateMany({
      where: { id, ...quiz }, data: { descriptionImageUrl: cover.url },
    });
    if (!saved.count) {
      await removeUnattachedQuizCover(cover.path);
      throw new ConflictError("The quiz or cover changed during generation. Try again.");
    }
    return successResponse({ url: cover.url });
  } catch (error) {
    return handleError(error);
  }
}
