import { createHash } from "node:crypto";
import { Difficulty, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, BadRequestError, ConflictError, NotFoundError } from "@/lib/errors";
import { createBackgroundTask } from "@/lib/services/background-task.service";
import { processAIQuizTask } from "@/lib/services/ai-quiz-processor.service";
import { importQuizDraft, parseQuizImport } from "@/lib/services/quiz-import.service";
import { assertRestoreUnlocked } from "@/lib/services/restore-lock.service";
import { hashContent, isAutopilotPaused, quizRevisionHash, readQuizRevision, validStandardQuiz } from "./batches";

const id = z.string().regex(/^[a-z0-9]{10,40}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.object({ quizId: id, contentHash: hash }).strict();
const requestId = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const questionInput = z.object({
  text: z.string().trim().min(1).max(400),
  topic: z.string().trim().min(1).max(160).optional(),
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
export const validateQuizSchema = z.object({ quizId: id }).strict();
export const publishQuizSchema = revision.extend({ confirmation: z.literal("PUBLISH") }).strict();
export const unpublishQuizSchema = revision.extend({ confirmation: z.literal("UNPUBLISH") }).strict();
export const scheduleQuizSchema = revision.extend({ publishAt: z.string().datetime({ offset: true }), confirmation: z.literal("SCHEDULE") }).strict();
export const performanceSchema = z.object({ quizId: id, from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() }).strict();
export const topSchema = z.object({ from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(), limit: z.number().int().min(1).max(50).default(10) }).strict();
export const searchAnalyticsSchema = z.object({ context: z.enum(["QUIZ", "TOPIC"]).optional(), limit: z.number().int().min(1).max(100).default(25) }).strict();
export const jobStatusSchema = z.object({ jobId: id }).strict();

function safeRequest(value: unknown) { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
function keyHash(ownerId: string, operation: string, key: string) { return createHash("sha256").update(JSON.stringify([ownerId, operation, key])).digest("hex"); }

async function idempotent<T>(ownerId: string, operation: string, key: string, request: unknown, run: () => Promise<T>): Promise<T> {
  const keyHashValue = keyHash(ownerId, operation, key);
  const requestJson = safeRequest(request);
  const existing = await prisma.sportstriviaMcpIdempotencyKey.findUnique({ where: { keyHash: keyHashValue } });
  if (existing && existing.expiresAt > new Date()) {
    if (hashContent(existing.request) !== hashContent(requestJson)) throw new ConflictError("That request ID already belongs to different content.");
    if (existing.response) return existing.response as T;
    throw new ConflictError("That request is already in progress. Retry with the same request ID.");
  }
  if (existing) await prisma.sportstriviaMcpIdempotencyKey.delete({ where: { keyHash: keyHashValue } });
  try {
    await prisma.sportstriviaMcpIdempotencyKey.create({ data: { ownerId, operation, keyHash: keyHashValue, request: requestJson, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictError("That request is already in progress. Retry with the same request ID.");
    throw error;
  }
  try {
    const response = await run();
    await prisma.sportstriviaMcpIdempotencyKey.update({ where: { keyHash: keyHashValue }, data: { response: safeRequest(response) } });
    return response;
  } catch (error) {
    await prisma.sportstriviaMcpIdempotencyKey.delete({ where: { keyHash: keyHashValue } }).catch(() => undefined);
    throw error;
  }
}

async function directEditable(input: z.infer<typeof revision>) {
  const quiz = await readQuizRevision(prisma, input.quizId);
  if (!quiz) throw new NotFoundError("Quiz not found.");
  if (quiz.status !== "DRAFT" || quiz.isPublished) throw new ConflictError("Only unpublished drafts can be changed.");
  if (quizRevisionHash(quiz) !== input.contentHash && hashContent(quiz) !== input.contentHash) throw new ConflictError("The quiz changed. Read it again before editing.");
  return quiz;
}

async function revisionResult(quizId: string) {
  const quiz = await readQuizRevision(prisma, quizId);
  if (!quiz) throw new NotFoundError("Quiz not found.");
  return { quizId, contentHash: quizRevisionHash(quiz) };
}

export async function createQuiz(ownerId: string, input: z.infer<typeof createQuizSchema>) {
  return idempotent(ownerId, "create_quiz", input.requestId, input, async () => {
    const parsed = parseQuizImport(input.quiz);
    if (!parsed.success || !validStandardQuiz(parsed.data)) throw new BadRequestError("Provide a valid standard quiz with 3–15 unique multiple-choice questions.");
    const quiz = await importQuizDraft(parsed.data);
    if (!quiz) throw new AppError(502, "Quiz draft could not be created.", "QUIZ_CREATE_FAILED");
    return revisionResult(quiz.id);
  });
}

export async function generateQuiz(ownerId: string, input: z.infer<typeof generateQuizSchema>) {
  return idempotent(ownerId, "generate_quiz", input.requestId, input, async () => {
    if (!process.env.OPENAI_API_KEY) throw new AppError(503, "Quiz generation is unavailable: OPENAI_API_KEY is not configured.", "GENERATOR_NOT_CONFIGURED");
    const task = await createBackgroundTask({ type: "AI_QUIZ_GENERATION", label: "MCP quiz • " + input.topic, input: { topic: input.topic, sport: input.sport, difficulty: input.difficulty, numQuestions: input.numQuestions, instructions: input.instructions } });
    await processAIQuizTask(task.id);
    const finished = await prisma.adminBackgroundTask.findUnique({ where: { id: task.id } });
    if (finished?.status !== "COMPLETED") throw new AppError(502, "Quiz generation failed. Inspect the job status for details.", "GENERATION_FAILED");
    const result = z.object({ quiz: z.unknown() }).safeParse(finished.result);
    if (!result.success) throw new AppError(502, "Quiz generation returned an invalid result.", "GENERATION_INVALID_RESULT");
    const parsed = parseQuizImport(result.data.quiz);
    if (!parsed.success || !validStandardQuiz(parsed.data)) throw new AppError(502, "Generated quiz did not pass standard validation.", "GENERATION_INVALID_QUIZ");
    const quiz = await importQuizDraft(parsed.data);
    if (!quiz) throw new AppError(502, "Generated quiz draft could not be created.", "QUIZ_CREATE_FAILED");
    return { ...(await revisionResult(quiz.id)), jobId: task.id };
  });
}

export async function updateQuiz(input: z.infer<typeof updateQuizSchema>) {
  await assertRestoreUnlocked();
  const current = await directEditable(input);
  await prisma.quiz.update({ where: { id: current.id }, data: { ...(input.title === undefined ? {} : { title: input.title }), ...(input.description === undefined ? {} : { description: input.description }), ...(input.sport === undefined ? {} : { sport: input.sport }), ...(input.difficulty === undefined ? {} : { difficulty: input.difficulty }), ...(input.seoTitle === undefined ? {} : { seoTitle: input.seoTitle }), ...(input.seoDescription === undefined ? {} : { seoDescription: input.seoDescription }), ...(input.seoKeywords === undefined ? {} : { seoKeywords: [...new Set(input.seoKeywords)] }) } });
  return revisionResult(current.id);
}

export async function addQuizQuestions(input: z.infer<typeof addQuestionsSchema>) {
  await assertRestoreUnlocked();
  const current = await directEditable(input);
  if (current.playMode !== "STANDARD" || current.questionSelectionMode !== "FIXED") throw new BadRequestError("Questions can only be added to a standard fixed-pool quiz.");
  await prisma.$transaction(async tx => {
    const general = await tx.topic.findFirst({ where: { slug: "general" }, select: { id: true } });
    if (!general) throw new BadRequestError("The General topic is missing.");
    const existing = new Set(current.questionPool.map(pool => pool.question.questionText.trim().toLowerCase()));
    for (const [offset, question] of input.questions.entries()) {
      if (existing.has(question.text.trim().toLowerCase())) throw new BadRequestError("The quiz would contain duplicate question text.");
      const created = await tx.question.create({ data: { topicId: general.id, type: "MULTIPLE_CHOICE", difficulty: question.difficulty, questionText: question.text, hint: question.hint ?? null, explanation: question.explanation ?? null, answers: { create: question.answers.map((answer, index) => ({ answerText: answer.text, isCorrect: answer.isCorrect, displayOrder: index })) } }, select: { id: true } });
      await tx.quizQuestionPool.create({ data: { quizId: current.id, questionId: created.id, order: current.questionPool.length + offset } });
    }
    await tx.quiz.update({ where: { id: current.id }, data: { updatedAt: new Date() } });
  }, { isolationLevel: "Serializable" });
  return revisionResult(current.id);
}

export async function removeQuizQuestions(input: z.infer<typeof removeQuestionsSchema>) {
  await assertRestoreUnlocked();
  const current = await directEditable(input);
  const selected = new Set(input.poolIds);
  if (input.poolIds.some(poolId => !current.questionPool.some(pool => pool.id === poolId))) throw new BadRequestError("Use question pool IDs from the selected quiz.");
  if (current.questionPool.length - selected.size < 3) throw new BadRequestError("A quiz must retain at least 3 questions.");
  await prisma.$transaction(async tx => {
    await tx.quizQuestionPool.deleteMany({ where: { quizId: current.id, id: { in: [...selected] } } });
    await tx.quiz.update({ where: { id: current.id }, data: { updatedAt: new Date() } });
  }, { isolationLevel: "Serializable" });
  return revisionResult(current.id);
}

export async function validateQuiz(input: z.infer<typeof validateQuizSchema>) {
  const quiz = await readQuizRevision(prisma, input.quizId);
  if (!quiz) throw new NotFoundError("Quiz not found.");
  const errors: string[] = [], warnings: string[] = [];
  const texts = quiz.questionPool.map(pool => pool.question.questionText.trim().toLowerCase());
  if (quiz.playMode !== "STANDARD") errors.push("Only standard quizzes are supported by this validator.");
  if (texts.length < 3 || texts.length > 15) errors.push("A standard quiz must contain 3–15 questions.");
  if (new Set(texts).size !== texts.length) errors.push("Question text is duplicated.");
  quiz.questionPool.forEach((pool, index) => { const answers = pool.question.answers; if (answers.length < 2 || answers.length > 4) errors.push(`Question ${index + 1} must have 2–4 answers.`); if (answers.filter(answer => answer.isCorrect).length !== 1) errors.push(`Question ${index + 1} must have exactly one correct answer.`); });
  if (!quiz.title.trim()) errors.push("Title is empty.");
  if (!quiz.seoTitle || !quiz.seoDescription) warnings.push("SEO title or description is missing.");
  return { valid: errors.length === 0, errors, warnings, contentHash: quizRevisionHash(quiz) };
}

async function publishGuard(input: z.infer<typeof revision>) { await assertRestoreUnlocked(); const quiz = await directEditable(input); const validation = await validateQuiz({ quizId: quiz.id }); if (!validation.valid) throw new BadRequestError("Quiz validation failed: " + validation.errors.join(" ")); return quiz; }
export async function publishQuiz(input: z.infer<typeof publishQuizSchema>) { const quiz = await publishGuard(input); const updated = await prisma.quiz.update({ where: { id: quiz.id }, data: { status: "PUBLISHED", isPublished: true, startTime: null } }); return { quizId: updated.id, status: updated.status, isPublished: updated.isPublished }; }
export async function unpublishQuiz(input: z.infer<typeof unpublishQuizSchema>) { await assertRestoreUnlocked(); const quiz = await readQuizRevision(prisma, input.quizId); if (!quiz) throw new NotFoundError("Quiz not found."); if (quizRevisionHash(quiz) !== input.contentHash && hashContent(quiz) !== input.contentHash) throw new ConflictError("The quiz changed. Read it again before editing."); const updated = await prisma.quiz.update({ where: { id: quiz.id }, data: { status: "DRAFT", isPublished: false } }); return { quizId: updated.id, status: updated.status, isPublished: updated.isPublished }; }
export async function scheduleQuiz(input: z.infer<typeof scheduleQuizSchema>) { const quiz = await publishGuard(input); const publishAt = new Date(input.publishAt); if (publishAt <= new Date()) throw new BadRequestError("publishAt must be in the future."); const updated = await prisma.quiz.update({ where: { id: quiz.id }, data: { startTime: publishAt, status: "DRAFT", isPublished: false } }); return { quizId: updated.id, status: updated.status, publishAt: updated.startTime?.toISOString() ?? null }; }

export async function getQuizPerformance(input: z.infer<typeof performanceSchema>) { const quiz = await prisma.quiz.findUnique({ where: { id: input.quizId }, select: { id: true, title: true } }); if (!quiz) throw new NotFoundError("Quiz not found."); const where = { quizId: input.quizId, ...(input.from || input.to ? { completedAt: { ...(input.from ? { gte: new Date(input.from) } : {}), ...(input.to ? { lte: new Date(input.to) } : {}) } } : {}) }; const [attempts, completed, correct] = await Promise.all([prisma.quizAttempt.count({ where }), prisma.quizAttempt.count({ where: { ...where, completedAt: { not: null } } }), prisma.quizAttempt.aggregate({ where, _avg: { score: true, averageResponseTime: true }, _sum: { correctAnswers: true, totalQuestions: true } })]); return { quizId: quiz.id, title: quiz.title, attempts, completed, completionRate: attempts ? completed / attempts : 0, averageScore: correct._avg.score ?? 0, averageResponseTime: correct._avg.averageResponseTime ?? 0, correctAnswers: correct._sum.correctAnswers ?? 0, totalQuestions: correct._sum.totalQuestions ?? 0 }; }
export async function getTopQuizzes(input: z.infer<typeof topSchema>) { const where = input.from || input.to ? { completedAt: { ...(input.from ? { gte: new Date(input.from) } : {}), ...(input.to ? { lte: new Date(input.to) } : {}) } } : {}; const groups = await prisma.quizAttempt.groupBy({ by: ["quizId"], where, _count: { _all: true }, _avg: { score: true }, orderBy: { _count: { quizId: "desc" } }, take: input.limit }); const quizzes = await prisma.quiz.findMany({ where: { id: { in: groups.map(group => group.quizId) } }, select: { id: true, title: true, slug: true } }); const byId = new Map(quizzes.map(quiz => [quiz.id, quiz])); return groups.map(group => ({ ...byId.get(group.quizId), attempts: group._count._all, averageScore: group._avg.score ?? 0 })); }
export async function getSearchAnalytics(input: z.infer<typeof searchAnalyticsSchema>) { const rows = await prisma.searchQuery.findMany({ where: input.context ? { context: input.context } : undefined, orderBy: [{ timesSearched: "desc" }, { lastSearchedAt: "desc" }], take: input.limit, select: { query: true, context: true, timesSearched: true, lastResultCount: true, lastSearchedAt: true } }); return { queries: rows.map(row => ({ ...row, lastSearchedAt: row.lastSearchedAt.toISOString() })) }; }
export async function getSystemHealth() { const checks: Record<string, unknown> = {}; try { await prisma.$queryRaw`SELECT 1`; checks.database = { ok: true }; } catch { checks.database = { ok: false }; } checks.generator = { quiz: Boolean(process.env.OPENAI_API_KEY), cover: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY) }; checks.autopilot = { enabled: process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED === "true", worker: "separate deployment; heartbeat not exposed" }; return { ok: checks.database && (checks.database as { ok: boolean }).ok === true, checks }; }
export async function getAutopilotStatus() { const paused = await isAutopilotPaused(); const counts = await prisma.autopilotBatch.groupBy({ by: ["status"], _count: { _all: true } }); return { enabled: process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED === "true", paused, worker: { status: "unverified", reason: "The worker is a separate process and no heartbeat is persisted." }, queue: Object.fromEntries(counts.map(row => [row.status, row._count._all])), generatorConfigured: { quiz: Boolean(process.env.OPENAI_API_KEY), cover: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY) } }; }
export async function getJobStatus(input: z.infer<typeof jobStatusSchema>) { const job = await prisma.autopilotBatch.findUnique({ where: { id: input.jobId }, select: { id: true, status: true, issue: true, attempts: true, quizId: true, createdAt: true, updatedAt: true } }); if (!job) throw new NotFoundError("Job not found."); return { ...job, createdAt: job.createdAt.toISOString(), updatedAt: job.updatedAt.toISOString() }; }
