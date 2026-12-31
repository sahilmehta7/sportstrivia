import type { Prisma } from "@prisma/client";

type Schedule = {
  isPublished: boolean;
  status: string;
  startTime?: Date | string | null;
  endTime?: Date | string | null;
};

export type QuizAvailability = "unpublished" | "upcoming" | "expired" | "playable";

/** Publication and schedule only. Auth, attempt limit and preview access are separate. */
export function quizAvailability(quiz: Schedule, now: Date): QuizAvailability {
  if (!quiz.isPublished || quiz.status !== "PUBLISHED") return "unpublished";
  if (quiz.endTime && new Date(quiz.endTime) < now) return "expired";
  if (quiz.startTime && new Date(quiz.startTime) > now) return "upcoming";
  return "playable";
}

/** Published detail URLs remain indexable under the incumbent SEO policy. */
export const publishedQuizWhere = { isPublished: true, status: "PUBLISHED" } as const;

/** SQL shape of the same schedule rules, with a caller-supplied reference clock. */
export function quizAvailabilityConditions(now: Date, comingSoon = false): Prisma.QuizWhereInput[] {
  return [
    comingSoon ? { startTime: { gt: now } } : {
      OR: [{ startTime: null }, { startTime: { lte: now } }],
    },
    { OR: [{ endTime: null }, { endTime: { gte: now } }] },
  ];
}
