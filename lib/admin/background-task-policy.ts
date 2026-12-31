import type { BackgroundTaskStatus, BackgroundTaskType } from "@prisma/client";

export function isRetryableBackgroundTask(task: { type: BackgroundTaskType; status: BackgroundTaskStatus }) {
  return (task.status === "FAILED" || task.status === "CANCELLED") &&
    (task.type === "AI_QUIZ_GENERATION" || task.type === "AI_TOPIC_QUESTION_GENERATION");
}

/** Restore/export workers do not promise cooperative cancellation. */
export function isCancellableBackgroundTask(task: { type: BackgroundTaskType; status: BackgroundTaskStatus }) {
  return (task.status === "PENDING" || task.status === "IN_PROGRESS") &&
    task.type !== "BACKUP_RESTORE" && task.type !== "BACKUP_CREATE";
}
