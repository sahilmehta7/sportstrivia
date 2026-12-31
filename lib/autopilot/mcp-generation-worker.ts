import { prisma } from "@/lib/db";
import { createBackgroundTask } from "@/lib/services/background-task.service";
import { processAIQuizTask } from "@/lib/services/ai-quiz-processor.service";
import { importQuizDraft, parseQuizImport } from "@/lib/services/quiz-import.service";
import { assertRestoreUnlocked, isRestoreLocked } from "@/lib/services/restore-lock.service";
import { quizRevisionHash, readQuizRevision, validStandardQuiz } from "./batches";
import { generateQuizSchema } from "./mcp-tools";

const maxAttempts = 3;
const leaseMs = 15 * 60_000;
const briefSchema = generateQuizSchema.omit({ requestId: true });

export async function processNextMcpGeneration() {
  if (await isRestoreLocked()) return null;
  const jobs = prisma.sportstriviaMcpGenerationJob;
  const now = new Date();
  const expired = { status: "RUNNING", leaseUntil: { lte: now } };
  await jobs.updateMany({
    where: { ...expired, attempts: { gte: maxAttempts } },
    data: { status: "FAILED", leaseUntil: null, errorCode: "WORKER_RETRY_LIMIT" },
  });
  const ready = { OR: [{ status: "PENDING" }, expired], attempts: { lt: maxAttempts } };
  const next = await jobs.findFirst({ where: ready, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!next) return null;
  const ownership = { id: next.id, status: "RUNNING", attempts: next.attempts + 1 };
  const claim = await jobs.updateMany({
    where: { ...ready, id: next.id, attempts: next.attempts },
    data: { status: "RUNNING", leaseUntil: new Date(now.getTime() + leaseMs), attempts: { increment: 1 } },
  });
  if (!claim.count) return null;

  let errorCode = "GENERATION_FAILED";
  try {
    if (!process.env.OPENAI_API_KEY) {
      errorCode = "GENERATOR_NOT_CONFIGURED";
      throw new Error("Missing worker configuration");
    }
    const brief = briefSchema.parse(next.brief);
    const task = await createBackgroundTask({ type: "AI_QUIZ_GENERATION", label: "MCP quiz generation", input: brief });
    await processAIQuizTask(task.id, task.attempt);
    const generated = await prisma.adminBackgroundTask.findUnique({
      where: { id: task.id }, select: { status: true, result: true },
    });
    if (generated?.status !== "COMPLETED") throw new Error("Generation did not complete");
    const output = generated.result;
    const parsed = parseQuizImport(output && typeof output === "object" && "quiz" in output ? output.quiz : null);
    if (!parsed.success || !validStandardQuiz(parsed.data) || parsed.data.questions?.length !== brief.numQuestions) {
      errorCode = "GENERATION_INVALID_QUIZ";
      throw new Error("Generated quiz failed validation");
    }
    await assertRestoreUnlocked();
    errorCode = "DRAFT_IMPORT_FAILED";
    await importQuizDraft(parsed.data, async (tx, quizId) => {
      const quiz = await readQuizRevision(tx, quizId);
      if (!quiz) throw new Error("Draft could not be read");
      const saved = await tx.sportstriviaMcpGenerationJob.updateMany({
        where: { ...ownership, leaseUntil: { gt: new Date() } },
        data: { status: "COMPLETED", leaseUntil: null, result: { quizId, contentHash: quizRevisionHash(quiz) } },
      });
      if (!saved.count) throw new Error("Generation lease expired or was replaced");
    });
  } catch {
    await jobs.updateMany({
      where: { ...ownership, leaseUntil: { gt: new Date() } },
      data: { status: "FAILED", leaseUntil: null, errorCode },
    });
    console.error(JSON.stringify({ event: "mcp_quiz_generation_failed", jobId: next.id, code: errorCode }));
  }
  return next.id;
}
