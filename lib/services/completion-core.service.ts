import type { Prisma } from "@prisma/client";
import { getTierForPoints, type TierProgress } from "@/lib/services/progression.service";

type Tx = Prisma.TransactionClient;
type CompletionInput = {
  userId: string;
  quizId: string;
  passed: boolean;
  isPracticeMode: boolean;
  completionBonus: number | null;
  basePoints: number;
  score: number;
  averageResponseTime: number;
  startedAt: Date;
  answers: { questionId: string; isCorrect: boolean; timeSpent: number }[];
};

/** Core effects share the attempt's transaction. Never perform network delivery here. */
export async function applyCompletionCore(tx: Tx, input: CompletionInput) {
  const { userId, quizId, answers } = input;
  // Different attempts can finish at once. Serialize their read-modify-write aggregates.
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: {
    currentStreak: true, longestStreak: true, lastActiveDate: true,
    totalPoints: true, experienceTier: true,
  } });
  const completedAt = new Date();

  let bonus = 0;
  if (input.passed && !input.isPracticeMode && (input.completionBonus ?? 0) > 0) {
    const award = await tx.quizCompletionBonusAward.createMany({
      data: [{ quizId, userId }], skipDuplicates: true,
    });
    if (award.count === 1) bonus = input.completionBonus!;
  }
  const totalPoints = input.basePoints + bonus;

  const today = new Date(completedAt);
  today.setHours(0, 0, 0, 0);
  const lastActive = user.lastActiveDate ? new Date(user.lastActiveDate) : null;
  lastActive?.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const currentStreak = lastActive?.getTime() === today.getTime() ? user.currentStreak
    : lastActive?.getTime() === yesterday.getTime() ? user.currentStreak + 1 : 1;
  const longestStreak = Math.max(user.longestStreak, currentStreak);

  // Group the persisted answers by their actual question topic.
  const questions = await tx.question.findMany({
    where: { id: { in: answers.map(answer => answer.questionId) } },
    select: { id: true, topicId: true },
  });
  const questionTopics = new Map(questions.map(question => [question.id, question.topicId]));
  const statsByTopic = new Map<string, { total: number; correct: number; time: number }>();
  for (const answer of answers) {
    const topicId = questionTopics.get(answer.questionId);
    if (!topicId) continue;
    const stats = statsByTopic.get(topicId) ?? { total: 0, correct: 0, time: 0 };
    stats.total++;
    if (answer.isCorrect) stats.correct++;
    stats.time += answer.timeSpent;
    statsByTopic.set(topicId, stats);
  }
  const previous = await tx.userTopicStats.findMany({
    where: { userId, topicId: { in: [...statsByTopic.keys()] } },
  });
  const previousByTopic = new Map(previous.map(stats => [stats.topicId, stats]));
  for (const [topicId, stats] of statsByTopic) {
    const old = previousByTopic.get(topicId);
    const questionsAnswered = (old?.questionsAnswered ?? 0) + stats.total;
    const questionsCorrect = (old?.questionsCorrect ?? 0) + stats.correct;
    const data = {
      questionsAnswered, questionsCorrect,
      successRate: questionsCorrect / questionsAnswered * 100,
      averageTime: ((old?.averageTime ?? 0) * (old?.questionsAnswered ?? 0) + stats.time) / questionsAnswered,
      lastAnsweredAt: completedAt,
    };
    await tx.userTopicStats.upsert({
      where: { userId_topicId: { userId, topicId } },
      create: { userId, topicId, ...data }, update: data,
    });
  }

  const newTotal = user.totalPoints + Math.max(0, totalPoints);
  const tier = getTierForPoints(newTotal);
  const progression: TierProgress = {
    ...tier, totalPoints: newTotal, leveledUp: tier.tier !== user.experienceTier,
  };
  await tx.user.update({
    where: { id: userId }, data: {
      currentStreak, longestStreak, lastActiveDate: completedAt,
      totalPoints: newTotal, experienceTier: tier.tier,
    },
  });

  if (!input.isPracticeMode) {
    const previous = await tx.quizLeaderboard.findUnique({ where: { quizId_userId: { quizId, userId } } });
    const totalTime = Math.max(0, Math.floor((completedAt.getTime() - input.startedAt.getTime()) / 1000));
    if (previous) {
      const better = totalPoints > previous.bestPoints || (
        totalPoints === previous.bestPoints &&
        (previous.averageResponseTime === 0 || input.averageResponseTime < previous.averageResponseTime)
      );
      await tx.quizLeaderboard.update({ where: { id: previous.id }, data: {
        attempts: { increment: 1 },
        ...(better && {
          bestScore: Math.max(input.score, previous.bestScore),
          bestTime: previous.bestTime === 0 ? totalTime : Math.min(totalTime, previous.bestTime),
          bestPoints: totalPoints, averageResponseTime: input.averageResponseTime,
        }),
      } });
    } else {
      await tx.quizLeaderboard.create({ data: {
        quizId, userId, bestScore: input.score, bestTime: totalTime,
        bestPoints: totalPoints, averageResponseTime: input.averageResponseTime, attempts: 1, rank: 0,
      } });
    }
  }

  const streakNotification = currentStreak > user.currentStreak ? {
    streak: currentStreak, longestStreak,
    day: today.toISOString().slice(0, 10),
    body: longestStreak > user.longestStreak
      ? `New personal best! You're on a ${currentStreak}-day streak.`
      : currentStreak === 1 ? "Streak started! Come back tomorrow to keep it alive."
        : `Your ${currentStreak}-day streak is alive. Keep it going!`,
  } : null;

  return { completedAt, totalPoints, bonus, progression, streakNotification };
}
