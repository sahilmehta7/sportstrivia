/** @jest-environment node */
import { prisma } from "@/lib/db";
import {
  addQuizQuestions, addQuestionsSchema, createQuiz, createQuizSchema, publishQuiz, removeQuizQuestions,
  scheduleQuiz, unpublishQuiz, updateQuiz, validateQuiz,
} from "@/lib/autopilot/mcp-tools";
import { buildPublicQuizWhereClause } from "@/lib/dto/quiz-filters.dto";

const run = process.env.RUN_MCP_LIFECYCLE_POSTGRES_TEST === "1" ? test : test.skip;

run("creates, retries, edits, schedules, publishes and unpublishes a website-only draft", async () => {
  try {
    const answers = [{ text: "Correct", isCorrect: true }, { text: "Incorrect", isCorrect: false }];
    const input = createQuizSchema.parse({
      requestId: "lifecycle-test",
      quiz: {
        title: "Football history", sport: "Football",
        questions: ["First?", "Second?", "Third?"].map(text => ({ text, answers })),
      },
    });
    const scopeOwner = "integration-test";
    const initial = await createQuiz(scopeOwner, input);
    await expect(createQuiz(scopeOwner, input)).resolves.toEqual(initial);
    await expect(createQuiz(scopeOwner, { ...input, quiz: {} })).rejects.toThrow("different content");
    expect(await prisma.quiz.count()).toBe(1);
    expect(await prisma.autopilotBatch.count()).toBe(0);

    const metadata = await updateQuiz({ ...initial, title: "Football history draft" });
    await expect(updateQuiz({ ...initial, title: "Stale update" })).rejects.toThrow("latest revision");
    const added = await addQuizQuestions(addQuestionsSchema.parse({
      quizId: metadata.quizId, contentHash: metadata.contentHash, questions: [{ text: "Fourth?", answers }],
    }));
    const pool = await prisma.quizQuestionPool.findMany({ where: { quizId: initial.quizId }, orderBy: { order: "asc" } });
    expect(pool).toHaveLength(4);
    const removed = await removeQuizQuestions({ ...added, poolIds: [pool[3].id] });
    await expect(validateQuiz({ quizId: initial.quizId, factCheck: false })).resolves.toMatchObject({ valid: true });

    const scheduled = await scheduleQuiz({ ...removed, confirmation: "SCHEDULE", publishAt: new Date(Date.now() + 60_000).toISOString() });
    expect(await prisma.quiz.count({ where: buildPublicQuizWhereClause({ comingSoon: true }) })).toBe(1);
    expect(await prisma.quiz.count({ where: buildPublicQuizWhereClause({}) })).toBe(0);
    const offline = await unpublishQuiz({ ...scheduled, confirmation: "UNPUBLISH" });
    const live = await publishQuiz({ ...offline, confirmation: "PUBLISH" });
    expect(live.publishAt).toBeNull();
    expect(await prisma.quiz.count({ where: buildPublicQuizWhereClause({}) })).toBe(1);
    const unpublished = await unpublishQuiz({ ...live, confirmation: "UNPUBLISH" });
    expect(unpublished.isPublished).toBe(false);
    expect(await prisma.autopilotBatch.count()).toBe(0);
  } finally {
    await prisma.$disconnect();
  }
}, 30_000);
