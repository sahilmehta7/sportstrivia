/** @jest-environment node */

// Mock next/server - must be before importing the route
jest.mock("next/server", () => ({
  NextResponse: {
    json: (body: any, init?: ResponseInit) => ({
      status: init?.status ?? 200,
      json: async () => body,
      ...init,
    }),
  },
  NextRequest: class {},
}));

import { POST } from "@/app/api/admin/ai/generate-quiz/process/route";

jest.mock("@/lib/auth-helpers", () => ({
  requireAdmin: jest.fn().mockResolvedValue({ id: "admin_123", role: "ADMIN" }),
}));

jest.mock("@/lib/services/ai-quiz-processor.service", () => ({
  processAIQuizTask: jest.fn(),
}));

jest.mock("@/lib/services/background-task.service", () => ({ getOwnedBackgroundTaskOrThrow: jest.fn() }));
const { getOwnedBackgroundTaskOrThrow } = require("@/lib/services/background-task.service");
const { requireAdmin } = require("@/lib/auth-helpers");
const { processAIQuizTask } = require("@/lib/services/ai-quiz-processor.service");

describe("/api/admin/ai/generate-quiz/process", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    processAIQuizTask.mockResolvedValue(undefined);
    requireAdmin.mockResolvedValue({ id: "admin_123", role: "ADMIN" });
    getOwnedBackgroundTaskOrThrow.mockReset().mockResolvedValueOnce({ type: "AI_QUIZ_GENERATION", status: "PENDING", attempt: 2 })
      .mockResolvedValue({ type: "AI_QUIZ_GENERATION", status: "COMPLETED", attempt: 2 });
  });

  const createMockRequest = (body: any, isInternalCall = false) => ({
    json: jest.fn().mockResolvedValue(body),
    headers: {
      get: jest.fn((name: string) => {
        if (name === "x-internal-call") {
          return isInternalCall ? "true" : null;
        }
        return null;
      }),
    },
  } as any);

  it("should process task with admin authentication", async () => {
    const req = createMockRequest({ taskId: "task_123" });

    const response = await POST(req);
    const json = await (response as any).json();

    expect(requireAdmin).toHaveBeenCalled();
    expect(processAIQuizTask).toHaveBeenCalledWith("task_123", 2);
    expect(json.data.taskId).toBe("task_123");
    expect(json.data.status).toBe("completed");
  });

  it("rejects forged internal calls without an admin session", async () => {
    requireAdmin.mockRejectedValueOnce(new Error("Unauthorized"));
    const req = createMockRequest({ taskId: "task_123" }, true);

    const response = await POST(req);
    const json = await (response as any).json();

    expect(requireAdmin).toHaveBeenCalled();
    expect(processAIQuizTask).not.toHaveBeenCalled();
    expect(json.error).toBeDefined();
  });

  it("should return error if taskId is missing", async () => {
    const req = createMockRequest({});

    const response = await POST(req);
    const json = await (response as any).json();

    expect(json.error).toContain("taskId is required");
    expect(processAIQuizTask).not.toHaveBeenCalled();
  });

  it("should handle processing errors", async () => {
    processAIQuizTask.mockRejectedValue(new Error("Processing failed"));

    const req = createMockRequest({ taskId: "task_123" });

    const response = await POST(req);
    const json = await (response as any).json();

    expect(json.error).toBeDefined();
    expect(processAIQuizTask).toHaveBeenCalledWith("task_123", 2);
  });
});
