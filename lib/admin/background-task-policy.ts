import type { BackgroundTaskStatus, BackgroundTaskType } from "@prisma/client";

export function isRetryableBackgroundTask(task: { type: BackgroundTaskType; status: BackgroundTaskStatus }) {
  return (task.status === "FAILED" || task.status === "CANCELLED") &&
    (task.type === "AI_QUIZ_GENERATION" || task.type === "AI_TOPIC_QUESTION_GENERATION" || task.type === "BACKUP_RESTORE");
}
