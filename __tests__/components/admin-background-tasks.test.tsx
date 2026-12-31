import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AdminBackgroundTask } from "@prisma/client";
import { AdminAiTasksClient } from "@/app/admin/ai-tasks/AdminAiTasksClient";
import { retryTask, cancelTask } from "@/app/admin/ai-tasks/actions";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("@/app/admin/ai-tasks/actions", () => ({ retryTask: jest.fn(), cancelTask: jest.fn() }));
function row(overrides: Partial<AdminBackgroundTask> = {}): AdminBackgroundTask {
  return {
    id: "task-1", userId: "admin-1", type: "AI_QUIZ_GENERATION",
    status: "FAILED", attempt: 2, label: "Cricket questions", input: null, result: null,
    errorMessage: "Provider timed out", startedAt: null, completedAt: null,
    cancelledAt: null, cancelledAttempt: null, createdAt: new Date("2026-12-31T00:00:00Z"),
    updatedAt: new Date("2026-12-31T00:00:00Z"), ...overrides,
  };
}

beforeEach(() => jest.clearAllMocks());

test("only tasks supported by the retry action offer Retry", () => {
  render(<AdminAiTasksClient initialTasks={[row(), row({ id: "task-2", type: "TOPIC_TYPE_AUDIT", label: "Taxonomy audit", errorMessage: null })]} />);
  expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
  expect(screen.getByText("Provider timed out")).toBeInTheDocument();
});

test("retry reports a server failure instead of silently resetting the interface", async () => {
  (retryTask as jest.Mock).mockRejectedValueOnce(new Error("Task changed"));
  render(<AdminAiTasksClient initialTasks={[row()]} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/retry/i));
  expect(retryTask).toHaveBeenCalledWith("task-1", 2);
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled());
});

test("successful retry shows a queued confirmation and refreshes the authoritative status", async () => {
  (retryTask as jest.Mock).mockResolvedValueOnce({ taskId: "task-1", attempt: 3, status: "PENDING" });
  render(<AdminAiTasksClient initialTasks={[row()]} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/queued/i));
  expect(mockRefresh).toHaveBeenCalled();
});

test("cancellation sends the displayed attempt and reports confirmed status", async () => {
  (cancelTask as jest.Mock).mockResolvedValueOnce({ taskId: "task-1", attempt: 2, status: "CANCELLED" });
  render(<AdminAiTasksClient initialTasks={[row({ status: "IN_PROGRESS" })]} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel task" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/cancelled/i));
  expect(cancelTask).toHaveBeenCalledWith("task-1", 2);
});

test("backup restore has neither generic retry nor cancellation controls", () => {
  render(<AdminAiTasksClient initialTasks={[
    row({ type: "BACKUP_RESTORE" }),
    row({ id: "task-2", type: "BACKUP_RESTORE", status: "IN_PROGRESS" }),
  ]} />);
  expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Cancel task" })).not.toBeInTheDocument();
});
