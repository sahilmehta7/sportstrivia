import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { handleError, successResponse } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { generateQuizCover, storeQuizCover } from "@/lib/services/quiz-cover.service";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
    const { id } = await params;
    const imageUrl = await storeQuizCover(id, await generateQuizCover(id));
    await prisma.quiz.update({ where: { id }, data: { descriptionImageUrl: imageUrl } });
    return successResponse({ url: imageUrl });
  } catch (error) {
    return handleError(error);
  }
}
