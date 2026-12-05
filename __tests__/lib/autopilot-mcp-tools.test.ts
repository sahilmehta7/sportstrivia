import { analyticsScope, mcpScopes, operationsScope, publishScope, quizWriteScope } from "@/lib/autopilot/oauth-scopes";
import { batchInputSchema, hashContent } from "@/lib/autopilot/batches";
import { createQuiz, createQuizSchema, generateQuizSchema, publishQuizSchema, scheduleQuizSchema, scheduleQuiz, updateQuiz } from "@/lib/autopilot/mcp-tools";
import { importQuizDraft } from "@/lib/services/quiz-import.service";
import { revalidatePath, revalidateTag } from "next/cache";

jest.mock("@/lib/db", () => ({
  prisma: {
    $transaction: jest.fn(),
    sportstriviaMcpIdempotencyKey: { findUnique: jest.fn(), create: jest.fn() },
  },
}));
jest.mock("@/lib/services/quiz-import.service", () => ({
  ...jest.requireActual("@/lib/services/quiz-import.service"),
  importQuizDraft: jest.fn(),
}));
jest.mock("@/lib/services/restore-lock.service", () => ({ assertRestoreUnlocked: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));
jest.mock("@/lib/autopilot/oauth", () => ({
  ...jest.requireActual("@/lib/autopilot/oauth"),
  authorizeMcp: jest.fn(),
  oauthConfig: () => ({ resource: "https://quiz.example.com/api/mcp" }),
}));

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
/** @jest-environment node */
import { prisma } from "@/lib/db";
import { POST } from "@/app/api/mcp/route";
import { authorizeMcp } from "@/lib/autopilot/oauth";

const quizId = "cm1234567890";
const draft = {
  id: quizId, slug: "football", title: "Football", status: "DRAFT", isPublished: false,
  playMode: "STANDARD", questionSelectionMode: "FIXED",
  questionPool: [1, 2, 3].map(i => ({ question: {
    type: "MULTIPLE_CHOICE", questionText: "Question " + i,
    answers: [{ answerText: "A", isCorrect: true }, { answerText: "B", isCorrect: false }],
  } })),
};

function transaction(batch: unknown = null) {
  const tx = {
    quiz: { findUnique: jest.fn().mockResolvedValue(draft), update: jest.fn() },
    autopilotBatch: { findUnique: jest.fn().mockResolvedValue(batch) },
  };
  jest.mocked(prisma.$transaction).mockImplementation(callback => callback(tx as never));
  return tx;
}

test("sets the website's timed availability fields without creating an Autopilot batch", async () => {
  const tx = transaction();
  const publishAt = new Date(Date.now() + 86_400_000);
  await scheduleQuiz({ quizId, contentHash: hashContent(draft), confirmation: "SCHEDULE", publishAt: publishAt.toISOString() });
  expect(tx.quiz.update).toHaveBeenCalledWith({
    where: { id: quizId }, data: { status: "PUBLISHED", isPublished: true, startTime: publishAt },
  });
  expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
});

test("rejects stale revisions and Autopilot edits before writing", async () => {
  const tx = transaction({ id: "batch" });
  await expect(updateQuiz({ quizId, contentHash: "a".repeat(64), title: "New title" })).rejects.toThrow("latest revision");
  await expect(updateQuiz({ quizId, contentHash: hashContent(draft), title: "New title" })).rejects.toThrow("Autopilot batch");
  expect(tx.quiz.update).not.toHaveBeenCalled();
});

test("writes the idempotency receipt inside the quiz import and replays it", async () => {
  const input = createQuizSchema.parse({
    requestId: "same-request",
    quiz: {
      title: "Football",
      questions: draft.questionPool.map(({ question }) => ({
        text: question.questionText,
        answers: question.answers.map(({ answerText, isCorrect }) => ({ text: answerText, isCorrect })),
      })),
    },
  });
  const receipts = jest.mocked(prisma.sportstriviaMcpIdempotencyKey);
  Object.assign(receipts, { create: jest.fn().mockResolvedValue({ id: "reservation" }) });
  const update = jest.fn();
  jest.mocked(importQuizDraft).mockImplementation(async (_quiz, afterImport) => {
    await afterImport?.({
      quiz: { findUnique: jest.fn().mockResolvedValue(draft) },
      sportstriviaMcpIdempotencyKey: { update },
    } as unknown as Parameters<NonNullable<typeof afterImport>>[0], quizId);
    return null;
  });
  const receipt = await createQuiz("owner", input);
  expect(update).toHaveBeenCalledWith({ where: { id: "reservation" }, data: { response: receipt } });
  Object.assign(receipts, { findUnique: jest.fn().mockResolvedValue({ requestHash: hashContent(input), response: receipt }) });
  await expect(createQuiz("owner", input)).resolves.toEqual(receipt);
  await expect(createQuiz("owner", { ...input, quiz: {} })).rejects.toThrow("different content");
  expect(importQuizDraft).toHaveBeenCalledTimes(1);
});

function rpc(method: string, params?: unknown) {
  return POST(new Request("https://quiz.example.com/api/mcp", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
}

test("publishing requires its own scope even when called directly", async () => {
  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set([quizWriteScope]) });
  const result = await (await rpc("tools/list")).json();
  expect(result.result.tools.map((tool: { name: string }) => tool.name)).not.toContain("publish_quiz");
  const rejected = await rpc("tools/call", { name: "publish_quiz", arguments: {} });
  expect(rejected.status).toBe(403);
  expect(rejected.headers.get("WWW-Authenticate")).toContain(publishScope);
});

test("publishing expires the cached definition and invalidates the detail page and sitemap", async () => {
  transaction();
  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set([publishScope]) });
  const response = await rpc("tools/call", {
    name: "publish_quiz", arguments: { quizId, contentHash: hashContent(draft), confirmation: "PUBLISH" },
  });
  expect((await response.json()).result.isError).toBeUndefined();
  expect(revalidateTag).toHaveBeenCalledWith("quiz-football", { expire: 0 });
  expect(revalidatePath).toHaveBeenCalledWith("/quizzes/football");
  expect(revalidatePath).toHaveBeenCalledWith("/sitemap.xml");
});

test("advertises the same topic and sport bounds as queue validation", async () => {
  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set(["sportstrivia:drafts"]) });
  const result = await (await rpc("tools/list")).json();
  const queue = result.result.tools.find((tool: { name: string }) => tool.name === "queue_quiz_draft");
  expect(queue.inputSchema.properties.input.oneOf[0].properties).toMatchObject({
    topic: { minLength: 3, maxLength: 160 }, sport: { minLength: 2, maxLength: 50 },
  });
});
