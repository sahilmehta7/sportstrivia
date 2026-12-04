import { analyticsScope, mcpScopes, operationsScope, publishScope, quizWriteScope } from "@/lib/autopilot/oauth-scopes";
import { batchInputSchema } from "@/lib/autopilot/batches";
import { createQuizSchema, generateQuizSchema, publishQuizSchema, scheduleQuizSchema } from "@/lib/autopilot/mcp-tools";

describe("Sportstrivia MCP tool contracts", () => {
  test("keeps generator constraints aligned with the queue endpoint", () => {
    expect(() => batchInputSchema.parse({ kind: "generate", topic: "x".repeat(161), sport: "football", difficulty: "EASY", numQuestions: 5 })).toThrow();
    expect(() => generateQuizSchema.parse({ requestId: "request-1", topic: "x".repeat(161), sport: "football", difficulty: "EASY", numQuestions: 5 })).toThrow();
    expect(generateQuizSchema.parse({ requestId: "request-1", topic: "East Bengal", sport: "football", difficulty: "EASY", numQuestions: 5 })).toMatchObject({ topic: "East Bengal" });
  });

  test("requires explicit idempotency and state-change confirmations", () => {
    expect(() => createQuizSchema.parse({ quiz: {} })).toThrow();
    expect(() => publishQuizSchema.parse({ quizId: "cm1234567890", contentHash: "a".repeat(64), confirmation: "PUBLISH_NOW" })).toThrow();
    expect(() => scheduleQuizSchema.parse({ quizId: "cm1234567890", contentHash: "a".repeat(64), publishAt: "2027-01-01T10:00:00+05:30", confirmation: "SCHEDULE" })).not.toThrow();
  });

  test("uses distinct least-privilege scopes", () => {
    expect(new Set(mcpScopes).size).toBe(mcpScopes.length);
    expect([quizWriteScope, publishScope, analyticsScope, operationsScope]).toEqual(expect.arrayContaining(mcpScopes.slice(2)));
    expect(quizWriteScope).not.toBe(publishScope);
    expect(analyticsScope).not.toBe(operationsScope);
  });
});
