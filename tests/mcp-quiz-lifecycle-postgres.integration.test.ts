/** @jest-environment node */
import { prisma } from "@/lib/db";
import {
  addQuizQuestions, addQuestionsSchema, createQuiz, createQuizSchema, publishQuiz, removeQuizQuestions,
  scheduleQuiz, unpublishQuiz, updateQuiz, validateQuiz, generateQuiz, generateQuizSchema, getJobStatus,
} from "@/lib/autopilot/mcp-tools";
import { buildPublicQuizWhereClause } from "@/lib/dto/quiz-filters.dto";
import { processNextMcpGeneration } from "@/lib/autopilot/mcp-generation-worker";
import { processAIQuizTask } from "@/lib/services/ai-quiz-processor.service";

jest.mock("@/lib/services/ai-quiz-processor.service", () => ({ processAIQuizTask: jest.fn() }));

const run = process.env.RUN_MCP_LIFECYCLE_POSTGRES_TEST === "1" ? test : test.skip;

run("creates, retries, edits, schedules, publishes and unpublishes a website-only draft", async () => {
  try {
    const answers = [{ text: "Correct", isCorrect: true }, { text: "Incorrect", isCorrect: false }];
    const input = createQuizSchema.parse({
      requestId: "lifecycle-test",
      quiz: {
        title: "Football history", sport: "Football",
        questions: ["First?", "Second?", "Third?"].map((text, index) => ({
          text, answers, topic: index === 2 ? "Football finals" : "General",
        })),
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
    const general = await prisma.topic.findUniqueOrThrow({ where: { slug: "general" } });
    expect(await prisma.quizTopicConfig.findFirst({ where: { quizId: initial.quizId, topicId: general.id } }))
      .toMatchObject({ questionCount: 3 });
    const finals = await prisma.topic.findUniqueOrThrow({ where: { slug: "football-finals" } });
    const removed = await removeQuizQuestions({ ...added, poolIds: [pool[2].id] });
    expect(await prisma.quizTopicConfig.count({ where: { quizId: initial.quizId, topicId: finals.id } })).toBe(0);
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

run("queues durable jobs, authorizes external owners and preserves failed job status", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "mocked-worker-key";
  try {
    const input = generateQuizSchema.parse({
      requestId: "generation-test", topic: "Football history", sport: "Football", difficulty: "EASY", numQuestions: 3,
    });
    const external = "external|owner-without-user-row";
    const [first, second] = await Promise.all([generateQuiz(external, input), generateQuiz(external, input)]);
    expect(first).toEqual(second);
    expect(first.status).toBe("PENDING");
    expect(processAIQuizTask).not.toHaveBeenCalled();
    await expect(getJobStatus("different-owner", first)).rejects.toThrow("Job not found");
    await expect(generateQuiz(external, { ...input, topic: "Different topic" })).rejects.toThrow("different content");
    jest.mocked(processAIQuizTask).mockRejectedValueOnce(new Error("raw provider error"));
    await expect(processNextMcpGeneration()).resolves.toBe(first.jobId);
    await expect(getJobStatus(external, first)).resolves.toMatchObject({
      id: first.jobId, status: "FAILED", errorCode: "GENERATION_FAILED",
    });
    await expect(generateQuiz(external, input)).resolves.toEqual({ jobId: first.jobId, status: "FAILED" });

    const success = await generateQuiz(external, { ...input, requestId: "successful-job" });
    jest.mocked(processAIQuizTask).mockImplementationOnce(async taskId => {
      const answers = [{ text: "A", isCorrect: true }, { text: "B", isCorrect: false }];
      await prisma.adminBackgroundTask.update({ where: { id: taskId }, data: {
        status: "COMPLETED",
        result: { quiz: { title: "Generated football quiz", sport: "Football",
          questions: ["One?", "Two?", "Three?"].map(text => ({ text, answers })) } },
      } });
    });
    await expect(processNextMcpGeneration()).resolves.toBe(success.jobId);
    await expect(getJobStatus(external, success)).resolves.toMatchObject({
      status: "COMPLETED", result: { quizId: expect.any(String), contentHash: expect.any(String) },
    });
  } finally {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    await prisma.$disconnect();
  }
}, 30_000);
