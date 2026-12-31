import type { Prisma } from "@prisma/client";
import { shuffleArray } from "@/lib/utils";
import { distinctChoices, singleCorrectAnswer } from "@/lib/validations/answer-choices";

type Candidate = { configId: string; quota: number; id: string };

export function playableTopicQuestion(question: {
  type: string;
  answers: { answerText: string; isCorrect: boolean }[];
}) {
  return (question.type === "MULTIPLE_CHOICE" || question.type === "IMAGE_BASED") &&
    question.answers.length >= 2 && singleCorrectAnswer(question.answers) && distinctChoices(question.answers);
}

export async function selectTopicQuestions(db: Prisma.TransactionClient, quizId: string, checkOnly = false) {
  // Read the current hierarchy in the caller's transaction. UNION terminates even on cyclic imports.
  const candidates = await db.$queryRaw<Candidate[]>`
    WITH RECURSIVE scope(config, topic) AS (
      SELECT id, "topicId" FROM "QuizTopicConfig" WHERE "quizId" = ${quizId} AND "questionCount" > 0
      UNION
      SELECT s.config, t.id FROM scope s JOIN "Topic" t ON t."parentId" = s.topic
    )
    SELECT c.id AS "configId", c."questionCount" AS quota, q.id
    FROM scope s JOIN "QuizTopicConfig" c ON c.id = s.config
    JOIN "Question" q ON q."topicId" = s.topic AND q.difficulty = c.difficulty
    WHERE q.type IN ('MULTIPLE_CHOICE', 'IMAGE_BASED')
    ORDER BY c."createdAt", c.id
  `;
  const groups = new Map<string, { quota: number; ids: string[]; selected: string[] }>();
  for (const row of candidates) {
    const group = groups.get(row.configId) ?? { quota: row.quota, ids: [], selected: [] };
    group.ids.push(row.id);
    groups.set(row.configId, group);
  }

  const used = new Set<string>();
  const checked = new Map<string, boolean>();
  // Same-difficulty subtrees are nested or disjoint. Let smaller pools claim first.
  const ordered = [...groups.values()].sort((a, b) => a.ids.length - b.ids.length);
  for (const group of ordered) {
    const ids = shuffleArray(group.ids.filter(id => !used.has(id)));
    for (let offset = 0; offset < ids.length && group.selected.length < group.quota; offset += 64) {
      const batch = ids.slice(offset, offset + 64);
      const unchecked = batch.filter(id => !checked.has(id));
      if (unchecked.length) {
        const questions = await db.question.findMany({
          where: { id: { in: unchecked } },
          select: { id: true, type: true, answers: { select: { answerText: true, isCorrect: true } } },
        });
        for (const q of questions) checked.set(q.id, playableTopicQuestion(q));
      }
      for (const id of batch) {
        if (!checked.get(id)) continue;
        if (checkOnly) return [id];
        used.add(id);
        group.selected.push(id);
        if (group.selected.length === group.quota) break;
      }
    }
  }
  return [...groups.values()].flatMap(group => group.selected);
}
