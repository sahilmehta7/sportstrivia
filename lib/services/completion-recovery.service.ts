import { prisma } from "@/lib/db";
import { z } from "zod";
import { checkAndAwardBadges } from "./badge.service";
import { touchCollectionProgressOnQuizCompletion } from "./collection.service";
import { recomputeUserProgress } from "./gamification.service";
import { createNotification } from "./notification.service";

const key = z.enum(["badges", "collections", "levels", "streak"]);
type Key = z.infer<typeof key>;
const payload = z.object({
  keys: z.array(key), topicId: z.string().nullable(), sport: z.string().nullable(),
  streak: z.object({ streak: z.number(), longestStreak: z.number(), day: z.string(), body: z.string() }).nullable(),
});

export async function drainEffects(keys: Key[], run: (key: Key) => Promise<unknown>,
  save: (remaining: Key[]) => Promise<boolean>) {
  let remaining = keys;
  for (const effect of keys) {
    try { await run(effect); }
    catch { console.error("[completion] failed effect", effect); continue; }
    remaining = remaining.filter(k => k !== effect);
    if (!await save(remaining)) break;
  }
  return remaining;
}

// Claim by compare-and-swap. A lost process releases its work after five minutes.
// No transaction stays open during notification delivery or nested service calls.
export async function recoverEffects(userId?: string) {
  const due = await prisma.quizAttempt.findMany({
    where: { userId, effectsDueAt: { lte: new Date() }, coreEffectsAppliedAt: { not: null } },
    orderBy: { effectsDueAt: "asc" }, take: userId ? 3 : 10,
    select: { id: true, userId: true, quizId: true, score: true, isPracticeMode: true,
      pendingEffects: true, effectsTries: true, effectsDueAt: true },
  });
  let claimed = 0;
  for (const row of due) {
    const lease = new Date(Date.now() + 300_000);
    const tries = row.effectsTries + 1;
    const claim = await prisma.quizAttempt.updateMany({
      where: { id: row.id, effectsTries: row.effectsTries, effectsDueAt: row.effectsDueAt },
      data: { effectsTries: tries, effectsDueAt: lease },
    });
    if (!claim.count) continue;
    claimed++;
    const where = { id: row.id, effectsTries: tries, effectsDueAt: lease };
    const parsed = payload.safeParse(row.pendingEffects);
    if (!parsed.success) {
      console.error("[completion] invalid work", row.id);
      await prisma.quizAttempt.updateMany({ where, data: { effectsDueAt: null } });
      continue;
    }
    const work = parsed.data;
    const { userId: uid, quizId, score, isPracticeMode } = row;
    const remaining = await drainEffects(work.keys, async effect => {
      switch (effect) {
        case "badges": return checkAndAwardBadges(uid, { quizId, score, isPracticeMode,
          sport: work.sport ?? undefined, topicId: work.topicId ?? undefined });
        case "collections": return touchCollectionProgressOnQuizCompletion(uid, quizId);
        case "levels": return recomputeUserProgress(uid);
        case "streak": {
          if (!work.streak) return;
          const { streak, longestStreak, body, day } = work.streak;
          return createNotification(uid, "STREAK_UPDATED", { streak, longestStreak }, {
            deliveryId: "quiz-streak-" + row.id,
            push: { title: "Streak update", body, url: "/profile/me", tag: "streak:" + day,
              data: { streak, longestStreak } },
          });
        }
      }
    }, async keys => (await prisma.quizAttempt.updateMany({
      where, data: { pendingEffects: keys.length ? { ...work, keys } : {}, ...(!keys.length && { effectsDueAt: null }) },
    })).count === 1);
    if (remaining.length) {
      await prisma.quizAttempt.updateMany({ where, data: {
        effectsDueAt: tries >= 8 ? null : new Date(Date.now() + 60_000 * 2 ** (tries - 1)),
      } });
      if (tries >= 8) console.error("[completion] exhausted retries", row.id, remaining);
    }
  }
  return claimed;
}
