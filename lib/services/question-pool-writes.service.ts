import { selectTopicQuestions } from "@/lib/services/topic-question-selection";
import { distinctChoices, singleCorrectAnswer } from "@/lib/validations/answer-choices";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { BadRequestError, NotFoundError } from "@/lib/errors";
import { syncTopicsFromQuestionPool } from "@/lib/services/quiz-topic-sync.service";

// Call after locking or updating the parent, so concurrent removals serialize with publication.
export async function assertLiveQuizSource(tx: Prisma.TransactionClient, quizId: string) {
  const quiz = await tx.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: {
      isPublished: true, status: true, playMode: true, questionSelectionMode: true,
      _count: { select: { questionPool: true, topicConfigs: true } },
    },
  });
  if (!quiz.isPublished || quiz.status !== "PUBLISHED") return;
  if (quiz.playMode === "GRID_3X3") {
    if (quiz._count.questionPool !== 9) throw new BadRequestError("A published grid needs nine cells.");
  } else if (quiz.questionSelectionMode === "TOPIC_RANDOM") {
    if (!quiz._count.topicConfigs) throw new BadRequestError("A published topic quiz needs a topic configuration.");
  } else if (!quiz._count.questionPool) {
    throw new BadRequestError("A published quiz needs at least one question. Add questions or save as a draft.");
  }

  const grid = quiz.playMode === "GRID_3X3";
  if (!grid && quiz.questionSelectionMode === "TOPIC_RANDOM") {
    if (!(await selectTopicQuestions(tx, quizId, true)).length) {
      throw new BadRequestError("No playable questions match the configured topics and difficulties.");
    }
    return;
  }
  const entries = await tx.quizQuestionPool.findMany({
    where: { quizId, ...(grid ? {} : { question: { type: "MULTIPLE_CHOICE" } }) },
    select: { question: { select: {
      questionText: true, answers: { select: { answerText: true, isCorrect: true } },
    } } },
  });
  for (const { question } of entries) {
    const { answers } = question;
    if (grid) {
      if (!answers.some(answer => answer.isCorrect && answer.answerText.trim())) {
        throw new BadRequestError("Each published grid cell needs at least one accepted answer.");
      }
    } else if (answers.length < 2 || !singleCorrectAnswer(answers) || !distinctChoices(answers)) {
      throw new BadRequestError(`Provide at least two distinct choices and one correct answer for “${question.questionText.slice(0, 100)}”.`);
    }
  }
}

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
    await assertLiveQuizSource(tx, quizId);
    return result;
  }, { timeout: options.timeout ?? 20_000, maxWait: options.maxWait });
}
