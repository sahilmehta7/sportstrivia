import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { BadRequestError, ConflictError } from "@/lib/errors";
import { assertRestoreUnlocked } from "@/lib/services/restore-lock.service";
import { parseQuizImport } from "@/lib/services/quiz-import.service";

export const batchInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("generate"),
    topic: z.string().trim().min(3).max(160),
    sport: z.string().trim().min(2).max(50),
    difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
    numQuestions: z.number().int().min(3).max(15),
  }).strict(),
  z.object({ kind: z.literal("import"), quiz: z.record(z.string(), z.unknown()) }).strict(),
]);

export const requestKeySchema = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);

export type BatchInput = z.infer<typeof batchInputSchema>;

export async function isAutopilotPaused() {
  if (process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED !== "true") return true;
  const setting = await prisma.appSettings.findUnique({ where: { key: "autopilot.paused" } });
  return setting?.value === "true";
}

export async function enqueueBatch(requestedBy: string, key: string, input: BatchInput) {
  await assertRestoreUnlocked();
  if (process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED !== "true") {
    throw new ConflictError("Autopilot is disabled. Use create_quiz or generate_quiz for a website-only draft.");
  }
  if (await isAutopilotPaused()) throw new ConflictError("Autopilot is paused. Check Content → Autopilot.");
  if (input.kind === "import") {
    const parsed = parseQuizImport(input.quiz);
    if (!parsed.success || !validStandardQuiz(parsed.data) || parsed.data.questions?.some(question => question.answers.some(answer => answer.imageUrl))) {
      throw new BadRequestError("Provide a valid standard quiz with 3–15 multiple-choice questions without answer images.");
    }
  }
  const requestKey = createHash("sha256").update(JSON.stringify([requestedBy, key])).digest("hex");
  const row = await prisma.autopilotBatch.upsert({
    where: { requestKey },
    update: {},
    create: { requestedBy, requestKey, input: input as Prisma.InputJsonValue },
    select: { id: true, status: true, input: true },
  });
  if (hashContent(row.input) !== hashContent(input)) {
    throw new ConflictError("That request ID already belongs to different content.");
  }
  return { id: row.id, status: row.status };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value instanceof Date) return value.toISOString();
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => [key, canonical(entry)]));
}

export function hashContent(value: unknown) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

export function validStandardQuiz(quiz: {
  playMode?: string;
  questions?: Array<{ type?: string; text: string; answers: Array<{ text: string; isCorrect: boolean }> }>;
}) {
  const questions = quiz.questions ?? [];
  const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  return (!quiz.playMode || quiz.playMode === "STANDARD") &&
    questions.length >= 3 && questions.length <= 15 &&
    new Set(questions.map(question => normalize(question.text))).size === questions.length &&
    questions.every(question => {
      const choices = question.answers.map(answer => normalize(answer.text));
      return (!question.type || question.type.toUpperCase() === "MULTIPLE_CHOICE") &&
        Boolean(normalize(question.text)) && choices.length >= 2 && choices.length <= 4 &&
        choices.every(Boolean) && new Set(choices).size === choices.length &&
        question.answers.filter(answer => answer.isCorrect).length === 1;
    });
}

export const quizRevisionInclude = {
  questionPool: {
    orderBy: [{ order: "asc" }, { id: "asc" }],
    include: { question: { include: { answers: { orderBy: { id: "asc" } } } } },
  },
  topicConfigs: { orderBy: { id: "asc" } },
} satisfies Prisma.QuizInclude;

export async function readQuizRevision(db: Pick<Prisma.TransactionClient, "quiz">, quizId: string) {
  return db.quiz.findUnique({
    where: { id: quizId },
    include: quizRevisionInclude,
  });
}

type QuizRevision = NonNullable<Awaited<ReturnType<typeof readQuizRevision>>>;

export function quizRevisionHash(quiz: QuizRevision) {
  const { updatedAt: _updatedAt, averageRating: _averageRating, totalReviews: _totalReviews, questionPool, ...content } = quiz;
  return hashContent({
    ...content,
    questionPool: questionPool.map(({ question, ...pool }) => {
      const { updatedAt: _questionUpdatedAt, timesAnswered: _answered, timesCorrect: _correct, ...questionContent } = question;
      return { ...pool, question: questionContent };
    }),
  });
}

export function matchesQuizRevision(quiz: QuizRevision, expected: string) {
  // Previously queued batches and clients may still hold a full-row hash.
  return quizRevisionHash(quiz) === expected || hashContent(quiz) === expected;
}

export async function readDraft(db: Pick<Prisma.TransactionClient, "quiz">, quizId: string) {
  const quiz = await readQuizRevision(db, quizId);
  if (!quiz || quiz.status !== "DRAFT" || quiz.isPublished || quiz.playMode !== "STANDARD") {
    throw new Error("The batch requires an unpublished standard quiz.");
  }
  if (!validStandardQuiz({
    questions: quiz.questionPool.map(({ question }) => ({
      type: question.type,
      text: question.questionText,
      answers: question.answers.map(answer => ({ text: answer.answerText, isCorrect: answer.isCorrect })),
    })),
  })) throw new Error("The quiz has invalid or duplicate multiple-choice questions.");
  return quiz;
}

export const editDraftSchema = z.object({
  batchId: z.string().regex(/^[a-z0-9]{10,40}$/),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().min(3).max(500),
}).strict();

export async function editDraft(input: z.infer<typeof editDraftSchema>) {
  await assertRestoreUnlocked();
  if (await isAutopilotPaused()) throw new ConflictError("Autopilot is paused. Check Content → Autopilot.");
  return prisma.$transaction(async tx => {
    const current = await tx.autopilotBatch.findUnique({ where: { id: input.batchId } });
    if (!current?.quizId || current.status !== "REVIEW" || current.contentHash !== input.contentHash ||
        !matchesQuizRevision(await readDraft(tx, current.quizId), input.contentHash)) {
      throw new ConflictError("The draft version changed or is no longer editable.");
    }
    await tx.quiz.update({
      where: { id: current.quizId },
      data: { title: input.title, description: input.description },
    });
    return tx.autopilotBatch.update({
      where: { id: current.id },
      data: { status: "QUEUED", attempts: 0, contentHash: null, previewKey: null, issue: null },
      select: { id: true, status: true },
    });
  }, { isolationLevel: "Serializable" });
}
