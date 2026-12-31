import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { BadRequestError, ConflictError, handleError, successResponse } from "@/lib/errors";
import { getOwnedBackgroundTaskOrThrow } from "@/lib/services/background-task.service";
import { processAIQuizTask } from "@/lib/services/ai-quiz-processor.service";

// Use Node.js runtime for long-running AI operations
export const runtime = 'nodejs';

// Increase route timeout for AI generation (can take 30-60 seconds for large quizzes)
// NOTE: Vercel timeout limits:
// - Hobby plan: 10 seconds max
// - Pro plan: 60 seconds max
// - Enterprise: Up to 300 seconds
// This route may timeout on Hobby/Pro plans. The main route uses after() for reliable processing.
export const maxDuration = 300; // 5 minutes - only honored on Enterprise plan

/**
 * POST /api/admin/ai/generate-quiz/process
 * 
 * Process a pending AI quiz task.
 * 
 * DEPRECATED: This route is kept for backwards compatibility and manual/external invocation.
 * The main route (/api/admin/ai/generate-quiz) now uses Next.js after() to process tasks
 * directly without requiring this HTTP endpoint.
 * 
 * Admin authentication is required for every HTTP invocation.
 */
export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin();

    const body = await request.json();
    const { taskId } = body;

    if (!taskId) {
      throw new BadRequestError("taskId is required");
    }

    const task = await getOwnedBackgroundTaskOrThrow(taskId, admin.id);
    if (task.type !== "AI_QUIZ_GENERATION" || task.status !== "PENDING") {
      throw new ConflictError("Only a pending AI quiz generation task can be processed.");
    }
    await processAIQuizTask(taskId, task.attempt);
    const current = await getOwnedBackgroundTaskOrThrow(taskId, admin.id);

    return successResponse({
      taskId,
      status: current.status.toLowerCase(),
      message: `Task status: ${current.status.toLowerCase()}`,
    });
  } catch (error) {
    return handleError(error);
  }
}
