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

function transaction(batch: unknown = null, revision = draft) {
  const tx = {
    quiz: { findUnique: jest.fn().mockResolvedValue(revision), update: jest.fn() },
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

test("registers each tool once and shows quiz creators their generation job status", async () => {
  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set(mcpScopes) });
  const all = await (await rpc("tools/list")).json();
  expect(all.result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
    "add_quiz_questions", "create_quiz", "edit_quiz_draft_metadata", "edit_quiz_draft_questions",
    "generate_quiz", "generate_quiz_draft_cover", "get_autopilot_status", "get_job_status",
    "get_quiz_performance", "get_search_analytics", "get_system_health", "get_top_quizzes",
    "list_content_batches", "publish_quiz", "queue_quiz_draft", "read_quiz",
    "remove_quiz_questions", "schedule_quiz", "search_quizzes", "unpublish_quiz",
    "update_quiz", "update_quiz_draft_seo", "upload_quiz_draft_cover", "validate_quiz",
  ]);

  const jobs = { findFirst: jest.fn().mockResolvedValueOnce({ id: quizId, status: "PENDING" }).mockResolvedValue(null) };
  const batches = { findFirst: jest.fn().mockResolvedValue({ id: quizId, status: "PENDING" }) };
  Object.assign(prisma, { sportstriviaMcpGenerationJob: jobs, autopilotBatch: batches });
  const params = { name: "get_job_status", arguments: { jobId: quizId } };

  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set([quizWriteScope]) });
  const creator = await (await rpc("tools/list")).json();
  expect(creator.result.tools.map((tool: { name: string }) => tool.name)).toContain("get_job_status");
  const generation = await (await rpc("tools/call", params)).json();
  expect(JSON.parse(generation.result.content[0].text)).toMatchObject({ kind: "quiz-generation", status: "PENDING" });
  expect(jobs.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: quizId, ownerId: "owner" } }));
  const deniedBatch = await (await rpc("tools/call", params)).json();
  expect(deniedBatch.result.isError).toBe(true);
  expect(batches.findFirst).not.toHaveBeenCalled();

  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set([operationsScope]) });
  const operations = await (await rpc("tools/list")).json();
  expect(operations.result.tools.map((tool: { name: string }) => tool.name)).toContain("get_job_status");
  const batch = await (await rpc("tools/call", params)).json();
  expect(JSON.parse(batch.result.content[0].text)).toMatchObject({ kind: "autopilot" });
  expect(batches.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: quizId, requestedBy: "owner" } }));
});


test("requires publish privileges for SEO-only changes to a live quiz", async () => {
  const live = { ...draft, status: "PUBLISHED", isPublished: true };
  const tx = transaction(null, live);
  const args = { quizId, contentHash: hashContent(live), seoTitle: "Football Trivia Quiz" };
  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set([quizWriteScope]) });
  const denied = await rpc("tools/call", { name: "update_quiz", arguments: args });
  expect((await denied.json()).result.isError).toBe(true);
  expect(tx.quiz.update).not.toHaveBeenCalled();

  jest.clearAllMocks();
  jest.mocked(authorizeMcp).mockResolvedValue({ subject: "owner", scopes: new Set([quizWriteScope, publishScope]) });
  const accepted = await rpc("tools/call", { name: "update_quiz", arguments: args });
  const result = (await accepted.json()).result;
  expect(result.isError).toBeUndefined();
  expect(JSON.parse(result.content[0].text)).toMatchObject({ quizId, slug: "football", status: "PUBLISHED", isPublished: true });
  expect(tx.quiz.update).toHaveBeenCalledWith({ where: { id: quizId }, data: { seoTitle: "Football Trivia Quiz" } });
  expect(revalidateTag).toHaveBeenCalledWith("quiz-football", { expire: 0 });
  expect(revalidatePath).toHaveBeenCalledWith("/quizzes/football");
  expect(revalidatePath).toHaveBeenCalledWith("/sitemap.xml");
});

test("published SEO permission does not allow changing editorial content or bypass revision and batch protections", async () => {
  const live = { ...draft, status: "PUBLISHED", isPublished: true };
  const tx = transaction(null, live);
  const args = { quizId, contentHash: hashContent(live), seoDescription: "History, teams and legends." };
  await expect(updateQuiz({ ...args, title: "A changed title" }, true)).rejects.toThrow("unpublished draft");
  await expect(updateQuiz({ ...args, contentHash: "a".repeat(64) }, true)).rejects.toThrow("latest revision");
  expect(tx.quiz.update).not.toHaveBeenCalled();
  const batched = transaction({ id: "batch" }, live);
  await expect(updateQuiz(args, true)).rejects.toThrow("Autopilot batch");
  expect(batched.quiz.update).not.toHaveBeenCalled();
});
