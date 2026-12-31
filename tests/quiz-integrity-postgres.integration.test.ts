/** @jest-environment node */
import { listUserInProgressCollections, startOrResumeCollection } from "@/lib/services/collection.service";
import { PUT as editQuestion } from "@/app/api/admin/questions/[id]/route";
import { PUT as editQuiz } from "@/app/api/admin/quizzes/[id]/route";
import type { NextRequest } from "next/server";
import { recoverEffects } from "@/lib/services/completion-recovery.service";
import { prisma } from "@/lib/db";
import { quizAvailability } from "@/lib/quiz-availability";
import { buildPublicQuizWhereClause } from "@/lib/dto/quiz-filters.dto";
import { requireAdmin, requireAuth } from "@/lib/auth-helpers";
import { POST as startAttempt } from "@/app/api/attempts/route";
import { PUT } from "@/app/api/attempts/[id]/answer/route";
import { POST as submitText } from "@/app/api/attempts/[id]/answers/text/route";
import { PATCH as complete } from "@/app/api/attempts/[id]/route";
import { DELETE as removeTopic, PATCH as editTopic } from "@/app/api/admin/quizzes/[id]/topics/route";
import { DELETE as removePool } from "@/app/api/admin/quizzes/[id]/questions/[poolId]/route";
import { POST as importPool } from "@/app/api/admin/quizzes/[id]/import/route";
import { POST as addPool } from "@/app/api/admin/quizzes/[id]/questions/route";

jest.mock("next/cache", () => ({ ...jest.requireActual("next/cache"), revalidatePath: jest.fn() }));
jest.mock("@/lib/auth-helpers", () => ({ requireAuth: jest.fn(), requireAdmin: jest.fn() }));
// Next's after() requires a request lifecycle. Keep it out of the database contract test.
jest.mock("next/server", () => ({ ...jest.requireActual("next/server"), after: jest.fn() }));

const enabled = process.env.RUN_QUIZ_INTEGRITY_POSTGRES_TEST === "1";
const suite = enabled ? describe : describe.skip;
function request(body: unknown) { return { json: async () => body } as NextRequest; }
const params = (id: string) => ({ params: Promise.resolve({ id }) });

suite("quiz persistence integrity", () => {
  let userId: string, quizId: string, gridId: string, questionId: string, answerId: string, foreignAnswerId: string, poolId: string, topicId: string;
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(url.hostname) ||
        !["/sportstrivia_integrity", "/postgres"].includes(url.pathname)) {
      throw new Error("Use only a disposable local integration database");
    }
    if (url.pathname === "/postgres") {
      const marker = await prisma.$queryRaw<Array<{name: string}>>`SELECT name FROM "DiscoveryFixtureMarker"`;
      if (marker[0]?.name !== "sportstrivia-discovery-fixture") throw new Error("Missing fixture marker");
    }
    userId = (await prisma.user.create({ data: { email: "integrity-fixture@example.test", role: "ADMIN" } })).id;
    jest.mocked(requireAuth).mockResolvedValue({ id: userId } as Awaited<ReturnType<typeof requireAuth>>);
    jest.mocked(requireAdmin).mockResolvedValue({ id: userId } as Awaited<ReturnType<typeof requireAdmin>>);
    topicId = (await prisma.topic.create({ data: { name: "Integrity", slug: "integrity-fixture" } })).id;
    const question = await prisma.question.create({ data: { topicId, questionText: "Name the team", answers: { create: [{ answerText: "Arsenal", isCorrect: true }, { answerText: "Chelsea", isCorrect: false }] } }, include: { answers: true } });
    questionId = question.id;
    answerId = question.answers.find(a => a.isCorrect)!.id;
    foreignAnswerId = (await prisma.question.create({ data: { topicId, questionText: "Other question", answers: { create: { answerText: "Other", isCorrect: true } } }, include: { answers: true } })).answers[0].id;
    quizId = (await prisma.quiz.create({ data: { title: "Integrity standard", slug: "integrity-standard" } })).id;
    gridId = (await prisma.quiz.create({ data: { title: "Integrity grid", slug: "integrity-grid", playMode: "GRID_3X3" } })).id;
    poolId = (await prisma.quizQuestionPool.create({ data: { quizId, questionId } })).id;
    await prisma.quizTopicConfig.create({ data: { quizId, topicId, difficulty: "MEDIUM", questionCount: 1 } });
  }, 30_000);
  afterAll(async () => { await prisma.$disconnect(); });
  async function attempt(quiz = quizId) {
    return prisma.quizAttempt.create({ data: { userId, quizId: quiz, selectedQuestionIds: [questionId], totalQuestions: 1 } });
  }

  test("coming-soon discovery excludes an already-ended quiz", async () => {
    const now = new Date("2026-12-31T10:00:00Z");
    const make = (slug: string, startTime: Date | null, endTime: Date | null) => prisma.quiz.create({
      data: { title: slug, slug, isPublished: true, status: "PUBLISHED", startTime, endTime },
    });
    const future = await make("integrity-future", new Date("2027-01-01T10:00:00Z"), null);
    const contradictory = await make("integrity-ended", new Date("2027-01-01T10:00:00Z"), new Date("2026-12-30T10:00:00Z"));
    const boundary = await make("integrity-boundary", now, now);
    const ids = [future.id, contradictory.id, boundary.id];
    const query = async (comingSoon: boolean) => (await prisma.quiz.findMany({
      where: { AND: [buildPublicQuizWhereClause({ comingSoon }, now), { id: { in: ids } }] },
      select: { id: true },
    })).map(q => q.id);
    expect(quizAvailability(future, now)).toBe("upcoming");
    expect(quizAvailability(contradictory, now)).toBe("expired");
    expect(quizAvailability(boundary, now)).toBe("playable");
    expect(quizAvailability({ ...boundary, isPublished: false }, now)).toBe("unpublished");
    expect(await query(true)).toEqual([future.id]);
    expect(await query(false)).toEqual([boundary.id]);
  });
  test("rejects an answer belonging to a different question", async () => {
    const run = await attempt();
    const response = await PUT(request({ questionId, answerId: foreignAnswerId, timeSpent: 5 }), params(run.id));
    expect(response.status).toBe(400);
    expect(await prisma.userAnswer.count({ where: { attemptId: run.id } })).toBe(0);
  });
  const native = process.env.QUIZ_INTEGRITY_NATIVE_POSTGRES === "1" ? test : test.skip;
  async function limitedQuiz(slug: string) {
    return prisma.quiz.create({ data: {
      title: slug, slug, isPublished: true, status: "PUBLISHED",
      maxAttemptsPerUser: 1, attemptResetPeriod: "NEVER",
      questionPool: { create: { questionId } },
    } });
  }
  test("counts only competitive attempts and preserves practice mode", async () => {
    const quiz = await limitedQuiz("integrity-attempt-practice");
    expect((await startAttempt(request({ quizId: quiz.id, isPracticeMode: true }))).status).toBe(201);
    const first = await startAttempt(request({ quizId: quiz.id }));
    expect(first.status).toBe(201);
    expect((await first.json()).data.attemptLimit).toMatchObject({ max: 1, remaining: 0 });
    expect((await startAttempt(request({ quizId: quiz.id }))).status).toBe(403);
    expect((await startAttempt(request({ quizId: quiz.id, isPracticeMode: true }))).status).toBe(201);
    expect(await prisma.quizAttempt.count({ where: { quizId: quiz.id, isPracticeMode: false } })).toBe(1);
  });
  test.each(["FIXED", "POOL_RANDOM", "TOPIC_RANDOM"] as const)("rejects publishing an empty %s quiz without changing its draft", async mode => {
    const quiz = await prisma.quiz.create({ data: {
      title: "Empty", slug: "empty-" + mode, questionSelectionMode: mode,
    } });
    const result = await editQuiz(request({ status: "PUBLISHED", isPublished: true }), params(quiz.id));
    expect(result.status).toBe(400);
    expect(await prisma.quiz.findUnique({ where: { id: quiz.id } })).toMatchObject({ isPublished: false, status: "DRAFT" });
  });

  test("rejects removal of the last live question and preserves its membership", async () => {
    const quiz = await limitedQuiz("integrity-last-live");
    const entry = await prisma.quizQuestionPool.findFirstOrThrow({ where: { quizId: quiz.id } });
    const result = await removePool(request({}), { params: Promise.resolve({ id: quiz.id, poolId: entry.id }) });
    expect(result.status).toBe(400);
    expect(await prisma.quizQuestionPool.count({ where: { quizId: quiz.id } })).toBe(1);
  });

  test("a live topic quiz retains its last configuration", async () => {
    const quiz = await prisma.quiz.create({ data: {
      title: "Topic", slug: "integrity-live-topic", isPublished: true, status: "PUBLISHED",
      questionSelectionMode: "TOPIC_RANDOM",
      topicConfigs: { create: { topicId, difficulty: "MEDIUM", questionCount: 1 } },
    }, include: { topicConfigs: true } });
    const configId = quiz.topicConfigs[0].id;
    const result = await removeTopic({ url: "https://example.test/?configId=" + configId } as NextRequest, params(quiz.id));
    expect(result.status).toBe(400);
    expect(await prisma.quizTopicConfig.count({ where: { quizId: quiz.id } })).toBe(1);
  });

  native("publishing and removing the final question cannot both succeed", async () => {
    const quiz = await prisma.quiz.create({ data: {
      title: "Publish race", slug: "integrity-publish-race", status: "DRAFT", isPublished: false,
      questionPool: { create: { questionId } },
    }, include: { questionPool: true } });
    const results = await Promise.all([
      editQuiz(request({ status: "PUBLISHED", isPublished: true }), params(quiz.id)),
      removePool(request({}), { params: Promise.resolve({ id: quiz.id, poolId: quiz.questionPool[0].id }) }),
    ]);
    expect(results.map(result => result.status).sort()).toEqual([200, 400]);
    const saved = await prisma.quiz.findUniqueOrThrow({ where: { id: quiz.id }, include: { questionPool: true } });
    expect(saved.questionPool).toHaveLength(saved.isPublished ? 1 : 0);
  });

  test("a live topic edit rolls back when the new difficulty has no eligible questions", async () => {
    const topic = await prisma.topic.create({ data: { name: "Level check", slug: "level-check" } });
    await prisma.question.create({ data: {
      topicId: topic.id, questionText: "Which team?", difficulty: "EASY",
      answers: { create: [{ answerText: "Arsenal", isCorrect: true }, { answerText: "Chelsea", isCorrect: false }] },
    } });
    const quiz = await prisma.quiz.create({ data: {
      title: "Levels", slug: "level-integrity", questionSelectionMode: "TOPIC_RANDOM",
      status: "PUBLISHED", isPublished: true,
      topicConfigs: { create: { topicId: topic.id, difficulty: "EASY", questionCount: 1 } },
    }, include: { topicConfigs: true } });
    const id = quiz.topicConfigs[0].id;
    const result = await editTopic({
      url: "https://example.test/?configId=" + id, json: async () => ({ difficulty: "HARD" }),
    } as unknown as NextRequest, params(quiz.id));
    expect(result.status).toBe(400);
    expect(await prisma.quizTopicConfig.findUnique({ where: { id } })).toMatchObject({ difficulty: "EASY" });
  });

  test("topic selection fills overlapping quotas and rejects an exhausted pool without charging an attempt", async () => {
    const root = await prisma.topic.create({ data: { name: "Selection root", slug: "selection-root" } });
    const child = await prisma.topic.create({ data: { name: "Selection child", slug: "selection-child", parentId: root.id } });
    const quiz = await prisma.quiz.create({ data: {
      title: "Selection", slug: "selection-integrity", questionSelectionMode: "TOPIC_RANDOM",
      topicConfigs: { create: [root, child].map(topic => ({ topicId: topic.id, difficulty: "MEDIUM", questionCount: 1 })) },
    } });
    const add = (topicId: string, choices: string[], type: "MULTIPLE_CHOICE" | "FILL_BLANK" = "MULTIPLE_CHOICE") =>
      prisma.question.create({ data: {
        topicId, type, questionText: "Team " + choices[0],
        answers: { create: choices.map((answerText, i) => ({ answerText, isCorrect: i === 0 })) },
      } });
    await add(child.id, ["Alias", "Grid"], "FILL_BLANK");
    await add(child.id, ["City", " CITY "]);
    await add(child.id, ["Alone"]);
    const publish = () => editQuiz(request({ status: "PUBLISHED", isPublished: true }), params(quiz.id));
    expect((await publish()).status).toBe(400);
    const narrow = await add(child.id, ["United", "City"]);
    const broad = await add(root.id, ["Arsenal", "Chelsea"]);
    expect((await publish()).status).toBe(200);
    const play = () => startAttempt(request({ quizId: quiz.id }));
    const ids = async () => (await (await play()).json()).data.questions.map((q: { id: string }) => q.id);
    expect((await ids()).sort()).toEqual([narrow.id, broad.id].sort());
    await prisma.question.delete({ where: { id: broad.id } });
    expect(await ids()).toEqual([narrow.id]);
    await prisma.question.delete({ where: { id: narrow.id } });
    expect((await play()).status).toBe(400);
    expect(await prisma.quizAttempt.count({ where: { quizId: quiz.id } })).toBe(2);
  });

  test("publication rejects a legacy multiple-choice question with one option", async () => {
    const malformed = await prisma.answer.findUniqueOrThrow({ where: { id: foreignAnswerId } });
    const quiz = await prisma.quiz.create({ data: {
      title: "Legacy", slug: "legacy-invalid-choice", status: "DRAFT", isPublished: false,
      questionPool: { create: { questionId: malformed.questionId } },
    } });
    const publish = () => editQuiz(request({ status: "PUBLISHED", isPublished: true }), params(quiz.id));
    expect((await publish()).status).toBe(400);
    expect((await prisma.quiz.findUniqueOrThrow({ where: { id: quiz.id } })).isPublished).toBe(false);
  });

  test("a published grid requires an answer per cell and permits aliases", async () => {
    const grid = await prisma.quiz.create({ data: {
      title: "Grid answers", slug: "grid-answer-check", playMode: "GRID_3X3",
    } });
    const save = (value: string) => editQuiz(request({
      status: "PUBLISHED", isPublished: true, playMode: "GRID_3X3",
      playConfig: { rows: ["A", "B", "C"], cols: ["D", "E", "F"],
        cells: [[value, "B", "C"], ["D", "E", "F"], ["G", "H", "I"]] },
    }), params(grid.id));
    expect((await save(" ")).status).toBe(400);
    expect(await prisma.quizQuestionPool.count({ where: { quizId: grid.id } })).toBe(0);
    expect((await save("United\nManchester United")).status).toBe(200);
    expect(await prisma.quizQuestionPool.count({ where: { quizId: grid.id } })).toBe(9);
  });

  test("admin edits preserve answer IDs and reject invalid or foreign choices atomically", async () => {
    const item = await prisma.question.create({ data: {
      topicId, questionText: "Which club?", answers: { create: [
        { answerText: "Arsenal", isCorrect: true }, { answerText: "City", isCorrect: false },
      ] },
    }, include: { answers: { orderBy: { answerText: "asc" } } } });
    const [a, b] = item.answers.map(({ id, answerText, isCorrect }) => ({ id, answerText, isCorrect }));
    const edit = (answers: unknown[]) => editQuestion(request({ questionText: "Which team?", answers }), params(item.id));
    for (const invalid of [[], [a], [a, { ...b, isCorrect: true }], [{ ...a, isCorrect: false }, b],
      [a, { ...b, answerText: "  ＡＲＳＥＮＡＬ " }], [a, { ...b, answerText: " " }],
      [a, { ...b, id: a.id }], [a, { ...b, id: foreignAnswerId }]]) {
      expect((await edit(invalid)).status).toBe(400);
    }
    expect((await prisma.question.findUniqueOrThrow({ where: { id: item.id } })).questionText).toBe("Which club?");
    const result = await edit([{ ...b, answerText: "Manchester City" }, a, { answerText: "Everton", isCorrect: false }]);
    expect(result.status).toBe(200);
    const saved = await prisma.answer.findMany({ where: { questionId: item.id } });
    expect(saved).toHaveLength(3);
    expect(saved).toEqual(expect.arrayContaining([expect.objectContaining(a),
      expect.objectContaining({ ...b, answerText: "Manchester City" })]));

    const run = await prisma.quizAttempt.create({ data: {
      quizId, userId, selectedQuestionIds: [item.id], totalQuestions: 1,
    } });
    const recorded = await prisma.userAnswer.create({ data: {
      attemptId: run.id, questionId: item.id, answerId: a.id, isCorrect: true,
    } });
    expect((await edit([{ ...b, isCorrect: true }, { answerText: "Spurs", isCorrect: false }])).status).toBe(409);
    expect(await prisma.answer.count({ where: { questionId: item.id } })).toBe(3);
    expect(await prisma.userAnswer.findUnique({ where: { id: recorded.id } })).toMatchObject({ answerId: a.id });
    expect((await edit([a, b])).status).toBe(200);
    expect(await prisma.answer.count({ where: { questionId: item.id } })).toBe(2);
  });

  test("admin schedule edits validate retained dates and clear only explicit nulls", async () => {
    const startTime = new Date("2030-02-01T10:00:25Z");
    const endTime = new Date("2030-02-01T12:00:00Z");
    const quiz = await prisma.quiz.create({ data: {
      title: "Schedule", slug: "integrity-edit-time", startTime, endTime, answersRevealTime: endTime,
    } });
    const edit = (body: unknown) => editQuiz(request(body), params(quiz.id));
    expect((await edit({ endTime: "2030-02-01T10:00" })).status).toBe(400);
    expect((await edit({ startTime: "2030-02-01T17:30:00+05:30" })).status).toBe(400);
    expect((await edit({ endTime: "2030-02-30T12:00" })).status).toBe(400);
    expect((await edit({ endTime: null, answersRevealTime: null })).status).toBe(200);
    expect(await prisma.quiz.findUnique({ where: { id: quiz.id } })).toMatchObject({
      startTime, endTime: null, answersRevealTime: null,
    });
  });

  test("a newly opened quiz returns a completed collection to the player's queue", async () => {
    const viewer = await prisma.user.create({ data: { email: "collection-viewer@example.test" } });
    const later = await limitedQuiz("collection-later");
    const open = await limitedQuiz("collection-open");
    await prisma.quiz.update({ where: { id: later.id }, data: { startTime: new Date(Date.now() + 86400000) } });
    const collection = await prisma.collection.create({ data: {
      name: "Schedule", slug: "integrity-schedule", status: "PUBLISHED",
      quizzes: { create: [{ quizId: later.id, order: 1 }, { quizId: open.id, order: 2 }] },
    } });
    expect(await startOrResumeCollection(viewer.id, collection.id)).toMatchObject({
      nextQuiz: { id: open.id }, progress: { totalQuizzes: 1 },
    });
    await prisma.quizAttempt.create({ data: {
      userId: viewer.id, quizId: open.id, totalQuestions: 1, selectedQuestionIds: [questionId], completedAt: new Date(),
    } });
    expect((await startOrResumeCollection(viewer.id, collection.id)).progress.completedAt).toBeTruthy();
    expect(await listUserInProgressCollections(viewer.id)).toEqual([]);
    await prisma.quiz.update({ where: { id: later.id }, data: { startTime: null } });
    expect(await listUserInProgressCollections(viewer.id)).toMatchObject([{
      nextQuiz: { id: later.id }, progress: { completedQuizCount: 1 }, collection: { totalQuizzes: 2 },
    }]);
  });

  test("resumes an owned open attempt at the limit without creating another or exposing keys", async () => {
    const quiz = await limitedQuiz("integrity-resume");
    const run = await attempt(quiz.id);
    const response = await startAttempt(request({ quizId: quiz.id, resumeAttemptId: run.id }));
    expect(response.status).toBe(200);
    const data = (await response.json()).data;
    expect(data.attempt.id).toBe(run.id);
    expect(data.questions.map((q: {id:string}) => q.id)).toEqual([questionId]);
    expect(data.questions[0].answers[0]).not.toHaveProperty("isCorrect");
    const other = await prisma.user.create({ data: { email: "other-resume@example.test" } });
    jest.mocked(requireAuth).mockResolvedValueOnce({ id: other.id } as Awaited<ReturnType<typeof requireAuth>>);
    expect((await startAttempt(request({ quizId: quiz.id, resumeAttemptId: run.id }))).status).toBe(404);
    const different = await limitedQuiz("integrity-different");
    expect((await startAttempt(request({ quizId: different.id, resumeAttemptId: run.id }))).status).toBe(404);
    await prisma.quizAttempt.update({ where: { id: run.id }, data: { startedAt: new Date(Date.now() - 86_401_000) } });
    expect((await startAttempt(request({ quizId: quiz.id, resumeAttemptId: run.id }))).status).toBe(410);
    await prisma.quizAttempt.update({ where: { id: run.id }, data: { completedAt: new Date() } });
    expect((await startAttempt(request({ quizId: quiz.id, resumeAttemptId: run.id }))).status).toBe(409);
    expect(await prisma.quizAttempt.count({ where: { quizId: quiz.id } })).toBe(1);
  });
  native("admits exactly one competitive attempt under concurrent starts", async () => {
    const quiz = await limitedQuiz("integrity-attempt-race");
    const responses = await Promise.all(Array.from({ length: 4 }, () =>
      startAttempt(request({ quizId: quiz.id }))
    ));
    expect(responses.map(response => response.status).sort()).toEqual([201, 403, 403, 403]);
    expect(await prisma.quizAttempt.count({ where: { quizId: quiz.id, isPracticeMode: false } })).toBe(1);
  });
  test("commits awarded points, topic stats, bonus and leaderboard with completion exactly once", async () => {
    const quiz = await limitedQuiz("integrity-atomic-completion");
    await prisma.quiz.update({ where: { id: quiz.id }, data: { completionBonus: 25 } });
    const run = await attempt(quiz.id);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const beforeTopic = await prisma.userTopicStats.findUnique({ where: { userId_topicId: { userId, topicId } } });
    const payload = request({ answers: [{ questionId, answerId, timeSpent: 5 }] });
    const response = await complete(payload, params(run.id));
    expect(response.status).toBe(200);
    const saved = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: run.id } });
    expect(saved.coreEffectsAppliedAt).not.toBeNull();
    expect(saved.completionBonusAwarded).toBe(25);
    expect((await response.json()).data).toMatchObject({ bonusStatus: "APPLIED", completionBonusAwarded: 25 });
    const updatedUser = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(updatedUser.totalPoints - before.totalPoints).toBe(saved.totalPoints);
    expect(await prisma.quizCompletionBonusAward.count({ where: { quizId: quiz.id, userId } })).toBe(1);
    expect(await prisma.quizLeaderboard.findUnique({ where: { quizId_userId: { quizId: quiz.id, userId } } }))
      .toMatchObject({ attempts: 1, bestPoints: saved.totalPoints });
    const stats = await prisma.userTopicStats.findUniqueOrThrow({ where: { userId_topicId: { userId, topicId } } });
    expect(stats.questionsAnswered - (beforeTopic?.questionsAnswered ?? 0)).toBe(1);
    const replay = await complete(payload, params(run.id));
    expect(replay.status).toBe(200);
    expect((await replay.json()).data).toMatchObject({ bonusStatus: "APPLIED", completionBonusAwarded: 25 });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totalPoints).toBe(updatedUser.totalPoints);
    expect((await prisma.quizLeaderboard.findUniqueOrThrow({ where: { quizId_userId: { quizId: quiz.id, userId } } })).attempts).toBe(1);
  });
  test("keeps practice points but excludes practice from bonus and ranked leaderboard", async () => {
    const quiz = await limitedQuiz("integrity-practice-core");
    await prisma.quiz.update({ where: { id: quiz.id }, data: { completionBonus: 25 } });
    const run = await prisma.quizAttempt.create({ data: {
      quizId: quiz.id, userId, isPracticeMode: true, selectedQuestionIds: [questionId], totalQuestions: 1,
    } });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect((await complete(request({ answers: [{ questionId, answerId, timeSpent: 5 }] }), params(run.id))).status).toBe(200);
    const saved = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: run.id } });
    expect(saved.completionBonusAwarded).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totalPoints - before.totalPoints).toBe(saved.totalPoints);
    expect(await prisma.quizCompletionBonusAward.count({ where: { quizId: quiz.id, userId } })).toBe(0);
    expect(await prisma.quizLeaderboard.count({ where: { quizId: quiz.id, userId } })).toBe(0);
  });
  native("serializes two completions for the same user and awards one bonus", async () => {
    const quiz = await limitedQuiz("integrity-concurrent-completion");
    await prisma.quiz.update({ where: { id: quiz.id }, data: { completionBonus: 25 } });
    // Distinct questions ensure their counter locks cannot serialize these attempts for us.
    const secondQuestion = await prisma.question.create({ data: {
      topicId, questionText: "Another team?", answers: { create: { answerText: "Liverpool", isCorrect: true } },
    }, include: { answers: true } });
    const runs = [await attempt(quiz.id), await prisma.quizAttempt.create({ data: {
      quizId: quiz.id, userId, selectedQuestionIds: [secondQuestion.id], totalQuestions: 1,
    } })];
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const beforeTopic = await prisma.userTopicStats.findUniqueOrThrow({ where: { userId_topicId: { userId, topicId } } });
    const responses = await Promise.all(runs.map((run, index) => complete(request({ answers: [{
      questionId: index === 0 ? questionId : secondQuestion.id,
      answerId: index === 0 ? answerId : secondQuestion.answers[0].id, timeSpent: 5,
    }] }), params(run.id))));
    expect(responses.map(response => response.status)).toEqual([200, 200]);
    const saved = await prisma.quizAttempt.findMany({ where: { id: { in: runs.map(run => run.id) } } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totalPoints - before.totalPoints)
      .toBe(saved.reduce((sum, run) => sum + run.totalPoints, 0));
    expect(await prisma.quizCompletionBonusAward.count({ where: { quizId: quiz.id, userId } })).toBe(1);
    expect(saved.map(run => run.completionBonusAwarded).sort()).toEqual([0, 25]);
    expect((await prisma.userTopicStats.findUniqueOrThrow({ where: { userId_topicId: { userId, topicId } } })).questionsAnswered - beforeTopic.questionsAnswered).toBe(2);
    expect((await prisma.quizLeaderboard.findUniqueOrThrow({ where: { quizId_userId: { quizId: quiz.id, userId } } })).attempts).toBe(2);
  });
  native("rolls back completion, progression and bonus if the leaderboard write fails", async () => {
    const quiz = await limitedQuiz("integrity-completion-rollback");
    await prisma.quiz.update({ where: { id: quiz.id }, data: { completionBonus: 25 } });
    const run = await attempt(quiz.id);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.$executeRaw`ALTER TABLE "QuizLeaderboard" ADD CONSTRAINT integrity_reject_leaderboard CHECK (attempts <> 1) NOT VALID`;
    try {
      const response = await complete(request({ answers: [{ questionId, answerId, timeSpent: 5 }] }), params(run.id));
      expect(response.status).toBe(500);
      expect((await prisma.quizAttempt.findUniqueOrThrow({ where: { id: run.id } })).completedAt).toBeNull();
      expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totalPoints).toBe(before.totalPoints);
      expect(await prisma.quizCompletionBonusAward.count({ where: { quizId: quiz.id, userId } })).toBe(0);
      expect(await prisma.userAnswer.count({ where: { attemptId: run.id } })).toBe(0);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "QuizLeaderboard" DROP CONSTRAINT integrity_reject_leaderboard`;
    }
  });
  test("reclaims an expired lease and checkpoints a streak notification without duplicating points", async () => {
    const run = await attempt();
    const work = { keys: ["streak"], topicId: null, sport: null,
      streak: { streak: 2, longestStreak: 2, body: "Two days", day: "2026-12-31" } };
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.quizAttempt.updateMany({ where: { userId }, data: { effectsDueAt: null } });
    await prisma.quizAttempt.update({ where: { id: run.id }, data: {
      completedAt: new Date(), coreEffectsAppliedAt: new Date(), effectsTries: 1,
      pendingEffects: work, effectsDueAt: new Date(Date.now() + 300000),
    } });
    expect(await recoverEffects(userId)).toBe(0);
    for (let i = 0; i < 2; i++) {
      await prisma.quizAttempt.update({ where: { id: run.id }, data: { effectsDueAt: new Date(0), pendingEffects: work } });
      const workers = process.env.QUIZ_INTEGRITY_NATIVE_POSTGRES === "1" ? 2 : 1;
      const counts = await Promise.all(Array.from({ length: workers }, () => recoverEffects(userId)));
      expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
      expect((await prisma.quizAttempt.findUniqueOrThrow({ where: { id: run.id } })).effectsDueAt).toBeNull();
    }
    expect(await prisma.notification.count({ where: { id: "quiz-streak-" + run.id } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totalPoints).toBe(before.totalPoints);
  });
  native("rolls back rarity counts when grid answer insertion fails", async () => {
    const run = await attempt(gridId);
    // Inject failure at the real database write, not in the application.
    await prisma.$executeRaw`ALTER TABLE "UserAnswer" ADD CONSTRAINT integrity_reject_time CHECK ("timeSpent" <> 123)`;
    try {
      const before = await prisma.questionAnswerStat.aggregate({ where: {questionId}, _sum: {correctCount: true} });
      const response = await submitText(request({ questionId, textAnswer: "Arsenal", timeSpent: 123 }), params(run.id));
      expect(response.status).toBe(500);
      expect(await prisma.userAnswer.count({ where: { attemptId: run.id } })).toBe(0);
      expect(await prisma.questionAnswerStat.aggregate({ where: {questionId}, _sum: {correctCount: true} })).toEqual(before);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "UserAnswer" DROP CONSTRAINT integrity_reject_time`;
    }
  });
  test("counts batched answers once and never counts a retry", async () => {
    const run = await attempt();
    const before = await prisma.question.findUniqueOrThrow({ where: { id: questionId } });
    const payload = request({ answers: [{ questionId, answerId, timeSpent: 5 }, { questionId, answerId, timeSpent: 5 }] });
    expect((await complete(payload, params(run.id))).status).toBe(200);
    expect((await complete(payload, params(run.id))).status).toBe(200);
    const after = await prisma.question.findUniqueOrThrow({ where: { id: questionId } });
    expect(after.timesAnswered - before.timesAnswered).toBe(1);
    expect(after.timesCorrect - before.timesCorrect).toBe(1);
    expect(await prisma.userAnswer.count({ where: { attemptId: run.id } })).toBe(1);
  });
  native("serializes duplicate grid submissions across connections", async () => {
    const run = await attempt(gridId);
    const before = await prisma.questionAnswerStat.aggregate({ where: { questionId }, _sum: { correctCount: true } });
    const responses = await Promise.all([1, 2].map(() => submitText(
      request({ questionId, textAnswer: "Arsenal", timeSpent: 6 }), params(run.id))));
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    const outcomes = await Promise.all(responses.map(r => r.json()));
    expect(outcomes.filter(r => r.data.alreadySubmitted)).toHaveLength(1);
    expect(await prisma.userAnswer.count({ where: { attemptId: run.id } })).toBe(1);
    const after = await prisma.questionAnswerStat.aggregate({ where: { questionId }, _sum: { correctCount: true } });
    expect((after._sum.correctCount ?? 0) - (before._sum.correctCount ?? 0)).toBe(1);
  });
  native("serializes a completion racing an individual answer", async () => {
    const run = await attempt();
    const payload = { questionId, answerId, timeSpent: 8 };
    const before = await prisma.question.findUniqueOrThrow({ where: { id: questionId } });
    const [submission, completion] = await Promise.all([
      PUT(request(payload), params(run.id)),
      complete(request({ answers: [payload] }), params(run.id)),
    ]);
    expect([200, 400]).toContain(submission.status);
    expect(completion.status).toBe(200);
    const stored = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: run.id }, include: { userAnswers: true } });
    expect(stored.score).toBe(100);
    expect(stored.userAnswers).toHaveLength(1);
    const after = await prisma.question.findUniqueOrThrow({ where: { id: questionId } });
    expect(after.timesAnswered - before.timesAnswered).toBe(1);
  });
  test("grid finish preserves persisted cell rarity points", async () => {
    const run = await attempt(gridId);
    const response = await submitText(request({ questionId, textAnswer: "Arsenal", timeSpent: 7 }), params(run.id));
    expect(response.status).toBe(200);
    const { data } = await response.json();
    const replay = await submitText(request({ questionId, textAnswer: "Chelsea", timeSpent: 5 }), params(run.id));
    expect((await replay.json()).data).toMatchObject({ alreadySubmitted: true, totalPoints: data.totalPoints });
    expect((await complete(request({}), params(run.id))).status).toBe(200);
    const finished = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: run.id } });
    expect(finished.totalPoints).toBe(data.totalPoints);
  });
  test("imports after the highest existing order and maintains topic configuration", async () => {
    const target = await prisma.quiz.create({ data: { title: "Import fixture", slug: "integrity-import" } });
    await prisma.quizQuestionPool.create({ data: { quizId: target.id, questionId, order: 12 } });
    const response = await importPool(request({
      questions: [{ text: "Who plays at Anfield?", difficulty: "MEDIUM", topic: "Integrity",
        answers: [{ text: "Liverpool", isCorrect: true }, { text: "Everton", isCorrect: false }] }],
    }), params(target.id));
    expect(response.status).toBe(201);
    expect((await prisma.quizQuestionPool.findMany({ where: { quizId: target.id }, orderBy: { order: "asc" } })).map(p => p.order))
      .toEqual([12, 13]);
    expect(await prisma.quizTopicConfig.findFirst({ where: { quizId: target.id, topicId } })).toMatchObject({ questionCount: 2 });
  });
  native("rolls back imported questions if synchronization fails", async () => {
    const target = await prisma.quiz.create({ data: { title: "Import rollback fixture", slug: "integrity-import-rollback" } });
    const before = await prisma.question.count({ where: { topicId } });
    await prisma.$executeRaw`ALTER TABLE "QuizTopicConfig" ADD CONSTRAINT integrity_reject_import CHECK ("questionCount" <> 1) NOT VALID`;
    try {
      const response = await importPool(request({
        questions: [{ text: "Name the club", difficulty: "MEDIUM", topic: "Integrity",
          answers: [{ text: "Liverpool", isCorrect: true }, { text: "Everton", isCorrect: false }] }],
      }), params(target.id));
      expect(response.status).toBe(500);
      expect(await prisma.quizQuestionPool.count({ where: { quizId: target.id } })).toBe(0);
      expect(await prisma.question.count({ where: { topicId } })).toBe(before);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "QuizTopicConfig" DROP CONSTRAINT integrity_reject_import`;
    }
  });
  test("pool deletion updates derived topic counts including the last question", async () => {
    const response = await removePool(request({}), { params: Promise.resolve({ id: quizId, poolId }) });
    expect(response.status).toBe(200);
    expect(await prisma.quizTopicConfig.count({ where: { quizId } })).toBe(0);
  });
  native("pool addition rolls back if topic synchronization fails", async () => {
    const empty = await prisma.quiz.create({ data: { title: "Rollback fixture", slug: "integrity-rollback" } });
    await prisma.$executeRaw`ALTER TABLE "QuizTopicConfig" ADD CONSTRAINT integrity_reject_count CHECK ("questionCount" <> 1) NOT VALID`;
    try {
      const response = await addPool(request({ questionId, points: 1 }), params(empty.id));
      expect(response.status).toBe(500);
      expect(await prisma.quizQuestionPool.count({ where: { quizId: empty.id, questionId } })).toBe(0);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "QuizTopicConfig" DROP CONSTRAINT integrity_reject_count`;
    }
  });
});
