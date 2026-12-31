import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { BadRequestError, NotFoundError } from "@/lib/errors";

type Transaction = Prisma.TransactionClient;

/** Serialize submissions and completion on the same attempt, across processes. */
export function withAttemptWrite<T>(attemptId: string, write: (tx: Transaction) => Promise<T>): Promise<T> {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "QuizAttempt" WHERE id = ${attemptId} FOR UPDATE`;
    return write(tx);
  }, { isolationLevel: "ReadCommitted", timeout: 20_000 });
}

/** Reuse the same MCQ validation for individual and batched answers. */
export function classifyChoice(answerId: string | null, choices: {id: string; isCorrect: boolean}[]) {
  const choice = choices.find(answer => answer.id === answerId);
  if (answerId !== null && !choice) throw new BadRequestError("Answer not part of this question");
  return { isCorrect: choice?.isCorrect ?? false, wasSkipped: answerId === null };
}

/** A question counter belongs to its persisted answer, not a request. */
export async function countPersistedAnswer(tx: Transaction, questionId: string, isCorrect: boolean) {
  await tx.question.update({
    where: { id: questionId },
    data: { timesAnswered: { increment: 1 }, ...(isCorrect && { timesCorrect: { increment: 1 } }) },
  });
}

export async function lockQuestion(tx: Transaction, questionId: string) {
  const rows = await tx.$queryRaw<{id: string}[]>`SELECT id FROM "Question" WHERE id = ${questionId} FOR NO KEY UPDATE`;
  if (!rows.length) throw new NotFoundError("Question not found");
}
