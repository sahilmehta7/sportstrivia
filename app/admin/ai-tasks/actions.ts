"use server";

import { requireAdmin } from "@/lib/auth-helpers";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { isRetryableBackgroundTask } from "@/lib/admin/background-task-policy";
import { ConflictError } from "@/lib/errors";
import {
  cancelBackgroundTask,
  getOwnedBackgroundTaskOrThrow,
  restartBackgroundTask,
} from "@/lib/services/background-task.service";

export async function retryTask(taskId: string, expectedAttempt: number) {
  const admin = await requireAdmin();
  const task = await getOwnedBackgroundTaskOrThrow(taskId, admin.id);
  if (task.attempt !== expectedAttempt) {
    throw new ConflictError("The task attempt changed. Refresh before retrying.");
  }
  if (!isRetryableBackgroundTask(task)) {
    throw new ConflictError("Retry is not available for this task type or status.");
  }

  const input = task.input;
  const uploadSessionId = input && typeof input === "object" && !Array.isArray(input) &&
    typeof input.uploadSessionId === "string" ? input.uploadSessionId : null;
  if (task.type === "BACKUP_RESTORE" && !uploadSessionId) {
    throw new ConflictError("Cannot retry restore task: missing upload session ID.");
  }

  const restarted = await restartBackgroundTask(taskId, expectedAttempt);
  after(async () => {
    try {
      if (task.type === "AI_QUIZ_GENERATION") {
        const { processAIQuizTask } = await import("@/lib/services/ai-quiz-processor.service");
        await processAIQuizTask(taskId, restarted.attempt);
      } else if (task.type === "AI_TOPIC_QUESTION_GENERATION") {
        const { processAIQuestionsTask } = await import("@/lib/services/ai-questions-processor.service");
        await processAIQuestionsTask(taskId, restarted.attempt);
      } else if (task.type === "BACKUP_RESTORE" && uploadSessionId) {
        const { processBackupRestoreTask } = await import("@/lib/services/backup-restore-task-processor.service");
        await processBackupRestoreTask({ taskId, uploadSessionId, actorId: admin.id, attempt: restarted.attempt });
      }
    } catch (error) {
      console.error("[AI Task] Retry callback failed", {
        taskId, taskType: task.type, attempt: restarted.attempt,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  revalidatePath("/admin/ai-tasks");
  return { taskId, attempt: restarted.attempt, status: restarted.status };
}

export async function cancelTask(taskId: string, expectedAttempt: number) {
  const admin = await requireAdmin();
  const task = await getOwnedBackgroundTaskOrThrow(taskId, admin.id);
  if (task.attempt !== expectedAttempt) {
    throw new ConflictError("The task attempt changed. Refresh before cancelling.");
  }
  const cancelled = await cancelBackgroundTask(task.id, expectedAttempt);
  if (!cancelled || cancelled.status !== "CANCELLED" || cancelled.attempt !== expectedAttempt) {
    throw new ConflictError("The task changed and could not be cancelled. Refresh its status.");
  }
  revalidatePath("/admin/ai-tasks");
  return { taskId, attempt: expectedAttempt, status: cancelled.status };
}
