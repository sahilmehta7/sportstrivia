import { Difficulty, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, BadRequestError, ConflictError, NotFoundError } from "@/lib/errors";
import { importQuizDraft, parseQuizImport } from "@/lib/services/quiz-import.service";
import { reconcileQuestionPool } from "@/lib/services/question-pool-writes.service";
import { assertRestoreUnlocked } from "@/lib/services/restore-lock.service";
import { isSupabaseConfigured } from "@/lib/supabase";
import { checkQuizFacts } from "./fact-check";
import { hashContent, matchesQuizRevision, quizRevisionHash, readQuizRevision, validStandardQuiz } from "./batches";

const id = z.string().regex(/^[a-z0-9]{10,40}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.object({ quizId: id, contentHash: hash }).strict();
const requestId = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const questionInput = z.object({
  text: z.string().trim().min(1).max(400),
  difficulty: z.nativeEnum(Difficulty).default(Difficulty.MEDIUM),
  hint: z.string().trim().min(1).max(400).nullable().optional(),
  explanation: z.string().trim().min(1).max(1200).nullable().optional(),
  answers: z.array(z.object({ text: z.string().trim().min(1).max(250), isCorrect: z.boolean() }).strict()).min(2).max(4),
}).strict().superRefine((value, ctx) => {
  if (value.answers.filter(answer => answer.isCorrect).length !== 1) ctx.addIssue({ code: "custom", path: ["answers"], message: "Exactly one answer must be correct." });
});

export const createQuizSchema = z.object({ requestId, quiz: z.record(z.string(), z.unknown()) }).strict();
export const generateQuizSchema = z.object({ requestId, topic: z.string().trim().min(3).max(160), sport: z.string().trim().min(2).max(50), difficulty: z.enum(["EASY", "MEDIUM", "HARD"]), numQuestions: z.number().int().min(3).max(15), instructions: z.string().trim().max(1000).optional() }).strict();
export const updateQuizSchema = revision.extend({
  title: z.string().trim().min(3).max(200).optional(), description: z.string().trim().max(2000).nullable().optional(), sport: z.string().trim().min(2).max(50).nullable().optional(), difficulty: z.nativeEnum(Difficulty).optional(), seoTitle: z.string().trim().max(100).nullable().optional(), seoDescription: z.string().trim().max(160).nullable().optional(), seoKeywords: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
}).strict().refine(value => Object.keys(value).some(key => !["quizId", "contentHash"].includes(key)), "At least one quiz field is required.");
export const addQuestionsSchema = revision.extend({ questions: z.array(questionInput).min(1).max(15) }).strict();
export const removeQuestionsSchema = revision.extend({ poolIds: z.array(id).min(1).max(15) }).strict();
export const validateQuizSchema = z.object({ quizId: id, factCheck: z.boolean().default(false) }).strict();
export const publishQuizSchema = revision.extend({ confirmation: z.literal("PUBLISH") }).strict();
export const unpublishQuizSchema = revision.extend({ confirmation: z.literal("UNPUBLISH") }).strict();
export const scheduleQuizSchema = revision.extend({ publishAt: z.string().datetime({ offset: true }), confirmation: z.literal("SCHEDULE") }).strict();
export const performanceSchema = z.object({ quizId: id, from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() }).strict();
export const topSchema = z.object({ from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(), limit: z.number().int().min(1).max(50).default(10) }).strict();
export const searchAnalyticsSchema = z.object({ context: z.enum(["QUIZ", "TOPIC"]).optional() }).strict();
export const jobStatusSchema = z.object({ jobId: id }).strict();

export class McpServiceError extends AppError {
  constructor(message: string, code: string, public readonly jobId?: string) {
    super(503, message, code);
  }
}

type Revision = z.infer<typeof revision>;
type Quiz = NonNullable<Awaited<ReturnType<typeof readQuizRevision>>>;
type Receipt = { quizId: string; contentHash: string; jobId?: string };
type ImportInput = Parameters<typeof importQuizDraft>[0];

function hasDatabaseCode(error: unknown, code: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function saveDraftOnce(
  ownerId: string, operation: string, key: string, input: unknown,
  prepare: () => Promise<{ quiz: ImportInput; jobId?: string }>,
): Promise<Receipt> {
  await assertRestoreUnlocked();
  const keyHash = hashContent([ownerId, operation, key]);
  const requestHash = hashContent(input);
  const receipts = prisma.sportstriviaMcpIdempotencyKey;
  const existing = await receipts.findUnique({ where: { keyHash } });
  if (existing) {
    if (existing.requestHash !== requestHash) throw new ConflictError("That request ID already belongs to different content.");
    if (existing.response) return existing.response as Receipt;
    if (existing.expiresAt > new Date()) throw new ConflictError("This request is still in progress. Retry with the same request ID.");
    await receipts.deleteMany({ where: { id: existing.id, expiresAt: { lte: new Date() }, response: { equals: Prisma.DbNull } } });
  }

  let reservation;
  try {
    reservation = await receipts.create({
      data: { ownerId, operation, keyHash, requestHash, expiresAt: new Date(Date.now() + 5 * 60_000) },
    });
  } catch (error) {
    if (hasDatabaseCode(error, "P2002")) {
      throw new ConflictError("This request is already reserved. Retry with the same request ID.");
    }
    throw error;
  }

  try {
    const { quiz, jobId } = await prepare();
    let receipt: Receipt | undefined;
    await importQuizDraft(quiz, async (tx, quizId) => {
      const result = await readQuizRevision(tx, quizId);
      if (!result) throw new NotFoundError("Draft could not be read.");
      receipt = { quizId, contentHash: quizRevisionHash(result), ...(jobId ? { jobId } : {}) };
      await tx.sportstriviaMcpIdempotencyKey.update({ where: { id: reservation.id }, data: { response: receipt } });
    });
    if (!receipt) throw new McpServiceError("Draft creation did not complete.", "QUIZ_CREATE_FAILED");
    return receipt;
  } catch (error) {
    // The import and receipt commit together. A successful but unacknowledged commit keeps its receipt.
    await receipts.deleteMany({ where: { id: reservation.id, response: { equals: Prisma.DbNull } } }).catch(() => undefined);
    throw error;
  }
}

export function createQuiz(ownerId: string, input: z.infer<typeof createQuizSchema>) {
  return saveDraftOnce(ownerId, "create_quiz", input.requestId, input, async () => {
    const parsed = parseQuizImport(input.quiz);
    if (!parsed.success || !validStandardQuiz(parsed.data)) {
      throw new BadRequestError("Provide a standard quiz with 3–15 unique multiple-choice questions and one correct answer each.");
    }
    return { quiz: parsed.data };
  });
}

export async function generateQuiz(ownerId: string, input: z.infer<typeof generateQuizSchema>) {
  await assertRestoreUnlocked();
  const { requestId, ...brief } = input;
  const requestKey = hashContent([ownerId, requestId]);
  const requestHash = hashContent(brief);
  const jobs = prisma.sportstriviaMcpGenerationJob;
  const select = { id: true, status: true, requestHash: true } as const;
  const existing = await jobs.findUnique({ where: { requestKey }, select });
  const job = existing ?? await jobs.create({ data: { ownerId, requestKey, requestHash, brief }, select }).catch(error => {
    if (!hasDatabaseCode(error, "P2002")) throw error;
    return jobs.findUniqueOrThrow({ where: { requestKey }, select });
  });
  if (job.requestHash !== requestHash) throw new ConflictError("That request ID already belongs to different content.");
  return { jobId: job.id, status: job.status };
}

async function changeQuiz(
  input: Revision, apply: (tx: Prisma.TransactionClient, quiz: Quiz) => Promise<unknown>,
  published = false,
  allowPublishedSeo = false,
) {
  await assertRestoreUnlocked();
  try {
    return await prisma.$transaction(async tx => {
      const quiz = await readQuizRevision(tx, input.quizId);
      if (!quiz) throw new NotFoundError("Quiz not found.");
      if (!matchesQuizRevision(quiz, input.contentHash)) throw new ConflictError("Read the quiz again to get its latest revision.");
      const batch = await tx.autopilotBatch.findUnique({ where: { quizId: quiz.id }, select: { id: true } });
      if (batch) throw new ConflictError("Manage this quiz through its Autopilot batch.");
      const isLive = quiz.status === "PUBLISHED" && quiz.isPublished;
      const isDraft = quiz.status === "DRAFT" && !quiz.isPublished;
      if (published ? !isLive : !isDraft && !(allowPublishedSeo && isLive)) {
        throw new ConflictError(published ? "This quiz is already offline." : "This operation requires an unpublished draft.");
      }
      await apply(tx, quiz);
      const updated = await readQuizRevision(tx, quiz.id);
      if (!updated) throw new NotFoundError("Quiz not found.");
      return { quizId: updated.id, slug: updated.slug, contentHash: quizRevisionHash(updated), status: updated.status,
        isPublished: updated.isPublished, publishAt: updated.startTime?.toISOString() ?? null };
    }, { isolationLevel: "Serializable", timeout: 15_000 });
  } catch (error) {
    if (hasDatabaseCode(error, "P2034")) {
      throw new ConflictError("A concurrent update changed the quiz. Read it again before retrying.");
    }
    throw error;
  }
}

export function updateQuiz(input: z.infer<typeof updateQuizSchema>, hasPublishScope = false) {
  const { quizId, contentHash, ...data } = input;
  // Published changes are restricted to search metadata, require both write and
  // publish privileges at the MCP boundary, and retain the revision/batch guards.
  const seoOnly = Object.keys(data).length > 0 &&
    Object.keys(data).every(key => ["seoTitle", "seoDescription", "seoKeywords"].includes(key));
  return changeQuiz({ quizId, contentHash }, tx => tx.quiz.update({ where: { id: quizId }, data }),
    false, hasPublishScope && seoOnly);
}

function assertFixed(quiz: Quiz) {
  if (quiz.playMode !== "STANDARD" || quiz.questionSelectionMode !== "FIXED") {
    throw new BadRequestError("Question changes require a standard quiz with a fixed question pool.");
  }
}

function validatePool(quiz: Quiz, additional: Array<z.infer<typeof questionInput>> = []) {
  return validStandardQuiz({
    playMode: quiz.playMode,
    questions: [
      ...quiz.questionPool.map(({ question }) => ({
        type: question.type, text: question.questionText,
        answers: question.answers.map(({ answerText, isCorrect }) => ({ text: answerText, isCorrect })),
      })),
      ...additional,
    ],
  });
}

export function addQuizQuestions(input: z.infer<typeof addQuestionsSchema>) {
  return changeQuiz(input, async (tx, quiz) => {
    assertFixed(quiz);
    if (!validatePool(quiz, input.questions)) {
      throw new BadRequestError("The resulting pool must have 3–15 unique questions, distinct choices and one correct answer per question.");
    }
    const topicId = quiz.questionPool[0]?.question.topicId ??
      (await tx.topic.findUnique({ where: { slug: "general" }, select: { id: true } }))?.id;
    if (!topicId) throw new BadRequestError("Add a General topic before adding questions to an empty quiz.");
    const lastOrder = Math.max(0, ...quiz.questionPool.map(row => row.order ?? 0));
    for (const [index, question] of input.questions.entries()) {
      await tx.quizQuestionPool.create({
        data: {
          quiz: { connect: { id: quiz.id } }, order: lastOrder + index + 1,
          question: { create: {
            topicId, difficulty: question.difficulty, questionText: question.text,
            hint: question.hint, explanation: question.explanation,
            answers: { create: question.answers.map(({ text, isCorrect }, displayOrder) => ({
              answerText: text, isCorrect, displayOrder,
            })) },
          } },
        },
      });
    }
    await reconcileQuestionPool(tx, quiz.id);
  });
}

export function removeQuizQuestions(input: z.infer<typeof removeQuestionsSchema>) {
  return changeQuiz(input, async (tx, quiz) => {
    assertFixed(quiz);
    const selected = new Set(input.poolIds);
    if (selected.size !== input.poolIds.length || input.poolIds.some(id => !quiz.questionPool.some(row => row.id === id))) {
      throw new BadRequestError("Supply distinct question pool IDs from this quiz.");
    }
    if (quiz.questionPool.length - selected.size < 3) throw new BadRequestError("A quiz must retain at least 3 questions.");
    await tx.quizQuestionPool.deleteMany({ where: { quizId: quiz.id, id: { in: input.poolIds } } });
    await reconcileQuestionPool(tx, quiz.id);
  });
}

function validateRevision(quiz: Quiz) {
  const errors: string[] = [];
  if (!quiz.title.trim()) errors.push("Title is empty.");
  if (quiz.questionSelectionMode !== "FIXED" || !validatePool(quiz)) {
    errors.push("Use a standard fixed pool of 3–15 unique multiple-choice questions with distinct choices and one correct answer each.");
  }
  const warnings = ["Factual accuracy requires editorial review."];
  if (!quiz.seoTitle || !quiz.seoDescription) warnings.push("SEO title or description is missing.");
  return { valid: errors.length === 0, errors, warnings, contentHash: quizRevisionHash(quiz) };
}

export async function validateQuiz(input: z.infer<typeof validateQuizSchema>) {
  const quiz = await readQuizRevision(prisma, input.quizId);
  if (!quiz) throw new NotFoundError("Quiz not found.");
  const validation = validateRevision(quiz);
  if (!input.factCheck || !validation.valid) return validation;
  const report = await checkQuizFacts(quiz.questionPool.map(({ id, question }) => ({
    questionId: id,
    question: question.questionText,
    answer: question.answers.find(answer => answer.isCorrect)!.answerText,
    explanation: question.explanation,
  })), 40_000);
  const current = await readQuizRevision(prisma, quiz.id);
  if (!current || !matchesQuizRevision(current, validation.contentHash)) {
    throw new ConflictError("The quiz changed during fact checking. Validate the latest revision.");
  }

  const errors: string[] = [];
  if (report.status !== "checked") {
    errors.push("Factual review was unavailable or incomplete. Review the answers manually or retry.");
  } else {
    const contradicted = report.checks.filter(check => check.verdict === "contradicted").length;
    const unverified = report.checks.filter(check => check.verdict === "unverified").length;
    if (contradicted) errors.push(`Answers contradicted by the review: ${contradicted}.`);
    if (unverified) errors.push(`Answers without sufficient supporting evidence: ${unverified}.`);
  }
  return { ...validation, factCheck: report, errors, valid: errors.length === 0 };
}

function releaseQuiz(input: Revision, startTime: Date | null) {
  return changeQuiz(input, (tx, quiz) => {
    const validation = validateRevision(quiz);
    if (!validation.valid) throw new BadRequestError(validation.errors.join(" "));
    const now = new Date();
    if (startTime && startTime <= now) throw new BadRequestError("publishAt must be in the future.");
    if (quiz.endTime && quiz.endTime <= (startTime ?? now)) {
      throw new BadRequestError("Publication must be before the quiz end time.");
    }
    return tx.quiz.update({ where: { id: quiz.id }, data: { status: "PUBLISHED", isPublished: true, startTime } });
  });
}

export function publishQuiz(input: z.infer<typeof publishQuizSchema>) {
  return releaseQuiz(input, null);
}

export function scheduleQuiz(input: z.infer<typeof scheduleQuizSchema>) {
  return releaseQuiz(input, new Date(input.publishAt));
}

export function unpublishQuiz(input: z.infer<typeof unpublishQuizSchema>) {
  return changeQuiz(input, tx => tx.quiz.update({
    where: { id: input.quizId }, data: { status: "DRAFT", isPublished: false, startTime: null },
  }), true);
}

function dateRange(input: { from?: string; to?: string }) {
  const from = input.from ? new Date(input.from) : undefined;
  const to = input.to ? new Date(input.to) : undefined;
  if (from && to && from >= to) throw new BadRequestError("from must precede to.");
  return { gte: from, lt: to };
}

export async function getQuizPerformance(input: z.infer<typeof performanceSchema>) {
  const startedAt = dateRange(input);
  return prisma.$transaction(async tx => {
    const quiz = await tx.quiz.findUnique({ where: { id: input.quizId }, select: { id: true, title: true } });
    if (!quiz) throw new NotFoundError("Quiz not found.");
    const where = { quizId: quiz.id, startedAt, isPracticeMode: false };
    const attempts = await tx.quizAttempt.count({ where });
    const completion = await tx.quizAttempt.aggregate({
      where: { ...where, completedAt: { not: null } },
      _count: true, _avg: { score: true, averageResponseTime: true },
      _sum: { correctAnswers: true, totalQuestions: true },
    });
    return {
      quizId: quiz.id, title: quiz.title, attempts, completed: completion._count,
      completionRate: attempts ? completion._count / attempts : 0,
      averageScore: completion._avg.score, averageResponseTime: completion._avg.averageResponseTime,
      correctAnswers: completion._sum.correctAnswers ?? 0, totalQuestions: completion._sum.totalQuestions ?? 0,
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function getTopQuizzes(input: z.infer<typeof topSchema>) {
  const groups = await prisma.quizAttempt.groupBy({
    by: ["quizId"], where: { isPracticeMode: false, completedAt: { ...dateRange(input), not: null } },
    _count: { _all: true }, _avg: { score: true },
    orderBy: [{ _count: { quizId: "desc" } }, { quizId: "asc" }], take: input.limit,
  });
  const quizzes = await prisma.quiz.findMany({
    where: { id: { in: groups.map(group => group.quizId) } },
    select: { id: true, title: true, slug: true },
  });
  const byId = new Map(quizzes.map(quiz => [quiz.id, quiz]));
  return groups.flatMap(group => {
    const quiz = byId.get(group.quizId);
    return quiz ? [{ ...quiz, completedAttempts: group._count._all, averageScore: group._avg.score }] : [];
  });
}

export async function getSearchAnalytics(input: z.infer<typeof searchAnalyticsSchema>) {
  const where = { context: input.context };
  const [totals, noResultRows] = await Promise.all([
    prisma.searchQuery.aggregate({ where, _count: true, _sum: { timesSearched: true } }),
    prisma.searchQuery.count({ where: { ...where, lastResultCount: 0 } }),
  ]);
  return { distinctQueries: totals._count, searches: totals._sum.timesSearched ?? 0,
    queriesWithNoResultsOnLastSearch: noResultRows };
}

export async function getSystemHealth() {
  let database = true;
  try { await prisma.$queryRaw`SELECT 1`; } catch { database = false; }
  return {
    ok: database, database,
    quizGeneratorConfigured: Boolean(process.env.OPENAI_API_KEY),
    coverGeneratorConfigured: Boolean(process.env.GEMINI_API_KEY),
    coverStorageConfigured: isSupabaseConfigured(),
  };
}

const heartbeatSchema = z.object({ at: z.string().datetime(), enabled: z.boolean(), generatorConfigured: z.boolean() });

function readHeartbeat(value?: string) {
  if (!value) return null;
  try { return heartbeatSchema.parse(JSON.parse(value)); } catch { return null; }
}

export async function getAutopilotStatus() {
  const [settings, counts] = await Promise.all([
    prisma.appSettings.findMany({ where: { key: { in: ["autopilot.paused", "autopilot.workerHeartbeat"] } } }),
    prisma.autopilotBatch.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const enabled = process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED === "true";
  const databasePaused = settings.find(setting => setting.key === "autopilot.paused")?.value === "true";
  const heartbeat = readHeartbeat(settings.find(setting => setting.key === "autopilot.workerHeartbeat")?.value);
  const age = heartbeat ? Date.now() - Date.parse(heartbeat.at) : null;
  return {
    enabled, databasePaused, paused: !enabled || databasePaused,
    worker: { ...heartbeat, status: age === null ? "unverified" : age >= 0 && age <= 15 * 60_000 ? "recent" : "stale" },
    queue: Object.fromEntries(counts.map(row => [row.status, row._count._all])),
  };
}

export async function getJobStatus(ownerId: string, input: z.infer<typeof jobStatusSchema>, includeAutopilot = false) {
  const generation = await prisma.sportstriviaMcpGenerationJob.findFirst({
    where: { id: input.jobId, ownerId },
    select: { id: true, status: true, attempts: true, result: true, errorCode: true, createdAt: true, updatedAt: true },
  });
  if (generation) return { kind: "quiz-generation", ...generation };
  if (!includeAutopilot) throw new NotFoundError("Job not found.");
  const batch = await prisma.autopilotBatch.findFirst({
    where: { id: input.jobId, requestedBy: ownerId },
    select: { id: true, status: true, attempts: true, quizId: true, createdAt: true, updatedAt: true },
  });
  if (!batch) throw new NotFoundError("Job not found.");
  return { kind: "autopilot", ...batch, ...(batch.status === "ATTENTION"
    ? { nextStep: "Review the batch in Content → Autopilot before retrying." } : {}) };
}
