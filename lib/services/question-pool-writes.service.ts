import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { syncTopicsFromQuestionPool } from "@/lib/services/quiz-topic-sync.service";

/** All fixed-pool mutations synchronize derived configs and update the quiz revision. */
export async function reconcileQuestionPool(tx: Prisma.TransactionClient, quizId: string) {
  const quiz = await tx.quiz.findUniqueOrThrow({ where: { id: quizId }, select: { questionSelectionMode: true } });
  if (quiz.questionSelectionMode === "FIXED") await syncTopicsFromQuestionPool(quizId, tx);
  await tx.quiz.update({ where: { id: quizId }, data: { updatedAt: new Date() } });
}

/** Lock the parent before any pool read/mutation, including order allocation. */
export function withQuestionPoolWrite<T>(
  quizId: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
  options: { timeout?: number; maxWait?: number; membershipChanged?: boolean } = {}
): Promise<T> {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{id: string}[]>`SELECT id FROM "Quiz" WHERE id = ${quizId} FOR UPDATE`;
    if (!rows.length) throw new NotFoundError("Quiz not found");
    const result = await write(tx);
    if (options.membershipChanged !== false) await reconcileQuestionPool(tx, quizId);
    else await tx.quiz.update({ where: { id: quizId }, data: { updatedAt: new Date() } });
    return result;
  }, { timeout: options.timeout ?? 20_000, maxWait: options.maxWait });
}
