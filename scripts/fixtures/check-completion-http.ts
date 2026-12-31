import assert from "node:assert/strict";
import { chromium } from "playwright";
import { encode } from "next-auth/jwt";
import { prisma } from "@/lib/db";

async function main() {
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "55439");
  assert.equal(process.env.DIRECT_URL, process.env.DATABASE_URL);
  const marker = await prisma.$queryRaw<{name: string}[]>`SELECT name FROM "DiscoveryFixtureMarker"`;
  assert.equal(marker[0]?.name, "sportstrivia-discovery-fixture");
  assert.equal(process.env.AUTH_SECRET, "local-ci-fixture-only-not-a-production-secret");
  const base = "http://127.0.0.1:3200";
  const owner = await prisma.user.create({ data: { email: "api-owner@example.test" } });
  const outsider = await prisma.user.create({ data: { email: "api-outsider@example.test" } });
  const topic = await prisma.topic.create({ data: { name: "API Fixture", slug: "api-fixture" } });
  const question = await prisma.question.create({ data: {
    topicId: topic.id, questionText: "Which is a football club?",
    answers: { create: [{ answerText: "Arsenal", isCorrect: true }, { answerText: "Wimbledon tournament", isCorrect: false }] },
  }, include: { answers: true } });
  const quiz = await prisma.quiz.create({ data: {
    title: "API reward fixture", slug: "api-reward-fixture", isPublished: true, status: "PUBLISHED",
    maxAttemptsPerUser: 1, completionBonus: 25, questionPool: { create: { questionId: question.id } },
  } });
  const cookieName = "__Secure-next-auth.session-token";
  const cookie = async (id: string, email: string) => cookieName + "=" + await encode({
    secret: process.env.AUTH_SECRET!, salt: cookieName, maxAge: 300, token: { sub: id, id, role: "USER", email },
  });
  const ownerCookie = await cookie(owner.id, owner.email);
  const otherCookie = await cookie(outsider.id, outsider.email);
  const call = (route: string, method: string, body?: unknown, sessionCookie?: string, origin = base) =>
    fetch(base + route, { method, headers: {
      "Content-Type": "application/json", Origin: origin, ...(sessionCookie ? { Cookie: sessionCookie } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: "manual" });
  const session = await call("/api/auth/session", "GET", undefined, ownerCookie);
  assert.equal((await session.json()).user.id, owner.id, "fixture session");
  const unauth = await call("/api/attempts", "POST", { quizId: quiz.id });
  assert.equal(unauth.status, 401, `unauthenticated POST: ${await unauth.text()}`);
  assert.equal((await call("/api/attempts", "POST", { quizId: quiz.id }, ownerCookie, "https://example.test")).status, 403);
  const started = await call("/api/attempts", "POST", { quizId: quiz.id }, ownerCookie);
  assert.equal(started.status, 201, `start: ${started.status !== 201 ? await started.text() : ""}`);
  const result = (await started.json()).data;
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].answers.some((answer: any) => "isCorrect" in answer), false);
  assert.equal(result.attemptLimit.remaining, 0);
  assert.equal((await call("/api/attempts", "POST", { quizId: quiz.id }, ownerCookie)).status, 403);
  const resume = { quizId: quiz.id, resumeAttemptId: result.attempt.id };
  assert.equal((await call("/api/attempts", "POST", resume, otherCookie)).status, 404);
  const restored = await call("/api/attempts", "POST", resume, ownerCookie);
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).data.attempt.id, result.attempt.id);
  const attemptRoute = "/api/attempts/" + result.attempt.id;
  assert.equal((await call(attemptRoute, "PATCH", {}, otherCookie)).status, 403);
  const payload = { answers: [{ questionId: question.id, answerId: question.answers.find(a => a.isCorrect)!.id, timeSpent: 5 }] };
  const completed = await call(attemptRoute, "PATCH", payload, ownerCookie);
  assert.equal(completed.status, 200, `complete: ${completed.status !== 200 ? await completed.text() : ""}`);
  const completion = (await completed.json()).data;
  assert.equal(completion.completionBonusAwarded, 25);
  assert.equal(completion.bonusStatus, "APPLIED");
  assert.equal(completion.attempt.score, 100);
  const replay = await call(attemptRoute, "PATCH", payload, ownerCookie);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).data.completionBonusAwarded, 25);
  const unauthorizedRead = await call(attemptRoute, "GET", undefined, otherCookie);
  assert.equal(unauthorizedRead.status, 401, `outsider GET: ${await unauthorizedRead.text()}`);
  const saved = await call(attemptRoute, "GET", undefined, ownerCookie);
  assert.equal(saved.status, 200);
  const savedData = (await saved.json()).data;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
  assert.equal(user.totalPoints, savedData.attempt.totalPoints);
  assert.equal(await prisma.quizCompletionBonusAward.count({ where: { quizId: quiz.id, userId: owner.id } }), 1);
  assert.equal(await prisma.quizLeaderboard.count({ where: { quizId: quiz.id, userId: owner.id } }), 1);
  if (process.env.GITHUB_ACTIONS || process.env.CHROMIUM_EXECUTABLE) {
    const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : { channel: "chrome" });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      // Supply the secure fixture session only on requests to the local HTTP server.
      await page.route(base + "/**", async route => {
        if (route.request().url().startsWith(base + "/_next/")) return route.continue();
        const response = await route.fetch({
          maxRedirects: 0,
          headers: { ...route.request().headers(), cookie: otherCookie },
        });
        await route.fulfill({ response });
      });
      const detail = base + "/quizzes/" + quiz.slug;
      const answer = page.getByText("Arsenal", { exact: true }).first();
      await page.goto(detail + "/play");
      await answer.waitFor();
      await page.reload();
      await answer.waitFor();
      await page.goto(detail);
      await page.getByRole("link", { name: "Resume quiz" }).click();
      await answer.waitFor();
      assert.equal(await prisma.quizAttempt.count({ where: { quizId: quiz.id, userId: outsider.id } }), 1);
      console.log("PASS: mobile Chrome reload and resume at the limit preserve a single attempt");
    } finally {
      await browser.close();
    }
  }
  console.log("PASS: authenticated HTTP start, origin/ownership enforcement, competitive limit, correct answer, committed bonus and points, results and replay");
}

main().finally(() => prisma.$disconnect()).catch(error => { console.error(error.message); process.exitCode = 1; });
