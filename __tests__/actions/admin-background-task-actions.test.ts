/** @jest-environment node */
import { BackgroundTaskStatus, BackgroundTaskType, Prisma } from "@prisma/client";
import { retryTask, cancelTask } from "@/app/admin/ai-tasks/actions";
import { prisma } from "@/lib/db";
import { after } from "next/server";

jest.mock("@/lib/auth-helpers", () => ({ requireAdmin: jest.fn(async () => ({ id: "admin-1" })) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next/server", () => ({ after: jest.fn() }));
jest.mock("@/lib/db", () => ({ prisma: { adminBackgroundTask: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() } } }));

const db = prisma.adminBackgroundTask;
type TaskState = {
  id: string;
  userId: string;
  type: BackgroundTaskType;
  status: BackgroundTaskStatus;
  attempt: number;
  result: unknown;
  input: unknown;
};

let task: TaskState;
beforeEach(() => {
  jest.clearAllMocks();
  task = { id: "task-1", userId: "admin-1", type: "AI_QUIZ_GENERATION", status: "FAILED", attempt: 2, result: { old: true }, input: {} };
  (db.findUnique as jest.Mock).mockImplementation(async () => ({ ...task }));
  // Model the guarded database update including Prisma's JSON-null and increment semantics.
  (db.updateMany as jest.Mock).mockImplementation(async ({ where, data }) => {
    if (where.id !== task.id || where.attempt !== undefined && where.attempt !== task.attempt ||
      where.status?.in && !where.status.in.includes(task.status)) return { count: 0 };
    task = { ...task, ...data, attempt: typeof data.attempt === "object" ? task.attempt + data.attempt.increment : task.attempt,
      result: data.result === Prisma.DbNull ? null : data.result ?? task.result };
    return { count: 1 };
  });
  (db.update as jest.Mock).mockImplementation(async ({ data }) => {
    task = { ...task, ...data, attempt: task.attempt + 1, result: data.result ?? task.result };
    return task;
  });
});

test("unsupported retry does not reset the failed task", async () => {
  task.type = "TOPIC_TYPE_AUDIT";
  await expect(retryTask(task.id, task.attempt)).rejects.toThrow(/retry/i);
  expect(task.status).toBe("FAILED");
  expect(task.attempt).toBe(2);
  expect(after).not.toHaveBeenCalled();
});

test("retry refuses a task owned by another admin", async () => {
  task.userId = "admin-2";
  await expect(retryTask(task.id, task.attempt)).rejects.toThrow(/not found/i);
  expect(task.status).toBe("FAILED");
  expect(after).not.toHaveBeenCalled();
});

test("retry refuses stale or currently active attempts", async () => {
  await expect(retryTask(task.id, 1)).rejects.toThrow(/changed|attempt/i);
  task.status = "IN_PROGRESS";
  await expect(retryTask(task.id, 2)).rejects.toThrow(/retry|changed/i);
  expect(task.attempt).toBe(2);
  expect(after).not.toHaveBeenCalled();
});

test("backup restore cannot bypass dedicated admission with generic retry", async () => {
  task.type = "BACKUP_RESTORE";
  task.input = { uploadSessionId: "validated-session" };
  await expect(retryTask(task.id, task.attempt)).rejects.toThrow(/retry/i);
  expect(task.status).toBe("FAILED");
  expect(task.attempt).toBe(2);
});

test("valid retry creates a new pending attempt, clears stale result and schedules one worker", async () => {
  await expect(retryTask(task.id, 2)).resolves.toMatchObject({ taskId: task.id, attempt: 3, status: "PENDING" });
  expect(task.result).toBeNull();
  expect(after).toHaveBeenCalledTimes(1);
  await expect(retryTask(task.id, 2)).rejects.toThrow();
  expect(after).toHaveBeenCalledTimes(1);
});

test("stale cancellation does not cancel a newer attempt", async () => {
  task.status = "IN_PROGRESS";
  await expect(cancelTask(task.id, 1)).rejects.toThrow(/changed|attempt/i);
  expect(task.status).toBe("IN_PROGRESS");
});

test("active backup restore cannot be cancelled through generic task controls", async () => {
  task.type = "BACKUP_RESTORE";
  task.status = "IN_PROGRESS";
  await expect(cancelTask(task.id, 2)).rejects.toThrow(/cancellation/i);
  expect(task.status).toBe("IN_PROGRESS");
});
