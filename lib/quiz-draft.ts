import { z } from "zod";

export const draftLifetime = 24 * 60 * 60 * 1000;

const schema = z.object({
  id: z.string().min(1),
  expires: z.number().finite(),
  deadline: z.number().finite(),
  answers: z.array(z.object({
    questionId: z.string(),
    answerId: z.string().nullable(),
    timeSpent: z.number().nonnegative(),
  })),
});

export type QuizDraft = z.infer<typeof schema>;

export function draftKey(userId: string, quizId: string) {
  return `sportstrivia:quiz:v1:${userId}:${quizId}`;
}

export function saveDraft(key: string, draft: QuizDraft | null) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // Keep playing in memory when browser storage is unavailable.
  }
}

export function readDraft(key: string): QuizDraft | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const draft = schema.parse(JSON.parse(raw));
    if (draft.expires > Date.now()) return draft;
  } catch {
    // Discard malformed drafts.
  }
  saveDraft(key, null);
  return null;
}
