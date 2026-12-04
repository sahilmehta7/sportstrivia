import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { handleError, successResponse } from "@/lib/errors";
import { importQuizDraft, parseQuizImport } from "@/lib/services/quiz-import.service";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    const parsed = parseQuizImport(await request.json());
    if (!parsed.success) {
      return Response.json({ error: "Invalid input", details: parsed.error.format() }, { status: 400 });
    }
    const quiz = await importQuizDraft(parsed.data);
    return successResponse({
      quiz,
      message: "Quiz imported successfully with automatically derived topic configurations",
    }, 201);
  } catch (error) {
    return handleError(error);
  }
}
