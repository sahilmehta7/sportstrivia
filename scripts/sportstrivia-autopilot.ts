import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AutopilotBatch, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { isRestoreLocked } from "@/lib/services/restore-lock.service";
import { createBackgroundTask } from "@/lib/services/background-task.service";
import { processAIQuizTask } from "@/lib/services/ai-quiz-processor.service";
import { importQuizDraft, parseQuizImport } from "@/lib/services/quiz-import.service";
import { batchInputSchema, enqueueBatch, isAutopilotPaused, matchesQuizRevision, quizRevisionHash, readDraft, validStandardQuiz } from "@/lib/autopilot/batches";
import { checkQuizFacts } from "@/lib/autopilot/fact-check";
import { metricoolPublisher, privateReelBucket, signedReel } from "@/lib/autopilot/publishing";
import { loadQuizForVideo } from "../video/load-quiz-for-video";
import { calculateVideoMetadataForQuiz } from "../video/calculate-video-metadata";
import { renderQuizVideo } from "../video/render-quiz-video";

const minimumLeadMs = 20 * 60 * 1000;

type ClaimedBatch = AutopilotBatch & { claimUntil: Date };

function leaseWhere(batch: ClaimedBatch, minimumMs = 0): Prisma.AutopilotBatchWhereInput {
  return {
    id: batch.id,
    status: batch.status,
    claimUntil: { equals: batch.claimUntil, gt: new Date(Date.now() + minimumMs) },
  };
}

async function enqueueCalendar() {
  const calendar = process.env.SPORTSTRIVIA_AUTOPILOT_CALENDAR;
  if (!calendar) return;
  const plans = z.array(z.object({
    id: z.string().regex(/^[a-z0-9-]{1,30}$/),
    weekday: z.number().int().min(0).max(6),
    brief: batchInputSchema,
  }).strict()).max(10).parse(JSON.parse(calendar));
  const india = new Date(Date.now() + 330 * 60000);
  for (const plan of plans.filter(entry => entry.weekday === india.getUTCDay())) {
    await enqueueBatch("worker:calendar", plan.id + "-" + india.toISOString().slice(0, 10), plan.brief);
  }
}

async function claimBatch() {
  const now = new Date();
  await prisma.autopilotBatch.updateMany({
    where: { status: "RELEASING", claimUntil: { lt: now } },
    data: { status: "ATTENTION", issue: "Release interrupted. Check the website and Metricool before requeuing." },
  });
  await prisma.autopilotBatch.updateMany({
    where: { status: "PREPARING", claimUntil: { lt: now }, attempts: { gte: 3 } },
    data: { status: "ATTENTION", issue: "Preparation reached its retry limit." },
  });
  await prisma.autopilotBatch.updateMany({
    where: { status: "PREPARING", claimUntil: { lt: now }, attempts: { lt: 3 } },
    data: { status: "QUEUED", claimUntil: null },
  });
  const batch = await prisma.autopilotBatch.findFirst({
    where: { status: "APPROVED" },
    orderBy: [{ reelAt: "asc" }, { createdAt: "asc" }],
  }) ?? await prisma.autopilotBatch.findFirst({
    where: { status: "QUEUED" },
    orderBy: { createdAt: "asc" },
  });
  if (!batch) return null;
  const status = batch.status === "APPROVED" ? "RELEASING" : "PREPARING";
  const claimUntil = new Date(now.getTime() + 30 * 60000);
  const updated = await prisma.autopilotBatch.updateMany({
    where: { id: batch.id, status: batch.status, updatedAt: batch.updatedAt },
    data: { status, attempts: { increment: 1 }, claimUntil },
  });
  return updated.count ? { ...batch, status, claimUntil, attempts: batch.attempts + 1 } satisfies ClaimedBatch : null;
}

async function generateDraft(batch: ClaimedBatch) {
  const input = batchInputSchema.parse(batch.input);
  let candidate: unknown;
  if (input.kind === "import") {
    candidate = input.quiz;
  } else {
    const task = await createBackgroundTask({
      type: "AI_QUIZ_GENERATION", label: "Autopilot quiz • " + input.topic,
      input: { ...input, effectiveTopic: input.topic, quizSport: input.sport },
    });
    await processAIQuizTask(task.id, task.attempt);
    const finished = await prisma.adminBackgroundTask.findUnique({ where: { id: task.id } });
    if (finished?.status !== "COMPLETED") throw new Error("Quiz generation did not complete.");
    const result = z.object({ quiz: z.unknown() }).parse(finished.result);
    candidate = result.quiz;
  }
  const parsed = parseQuizImport(candidate);
  if (!parsed.success || !validStandardQuiz(parsed.data) || parsed.data.questions?.some(question => question.answers.some(answer => answer.imageUrl))) {
    throw new Error("The proposed quiz did not pass standard multiple-choice validation.");
  }
  // The quiz and its association are committed together so lease recovery cannot duplicate it.
  const quiz = await importQuizDraft(parsed.data, async (tx, quizId) => {
    const changed = await tx.autopilotBatch.updateMany({
      where: { ...leaseWhere(batch), quizId: null },
      data: { quizId },
    });
    if (!changed.count) throw new Error("Preparation lease changed.");
  });
  if (!quiz) throw new Error("Draft import failed.");
  return quiz.id;
}

async function prepare(batch: ClaimedBatch) {
  const quizId = batch.quizId ?? await generateDraft(batch);
  const renderInput = {
    quizId, videoFormat: "shorts" as const, questionLimit: 3, questionTimeLimitSeconds: 7, seed: batch.id,
  };
  const { draft, quizData } = await prisma.$transaction(async tx => ({
    draft: await readDraft(tx, quizId),
    quizData: await loadQuizForVideo(renderInput, { allowDraft: true, db: tx }),
  }), { isolationLevel: "RepeatableRead" });
  const contentHash = quizRevisionHash(draft);
  const factCheck = await checkQuizFacts(draft.questionPool.map(({ question }) => ({
    questionId: question.id,
    question: question.questionText,
    answer: question.answers.find(answer => answer.isCorrect)!.answerText,
    explanation: question.explanation,
  })));
  // Use the built-in theme and text only. Do not fetch editor-controlled media in the renderer.
  quizData.quiz.coverImageUrl = null;
  quizData.questions = quizData.questions.map(question => ({ ...question, voiceoverSrc: null }));
  const { props } = calculateVideoMetadataForQuiz(renderInput, quizData);
  if (!matchesQuizRevision(await readDraft(prisma, quizId), contentHash)) {
    throw new Error("The draft changed during preparation. Regenerate its preview.");
  }

  const directory = await mkdtemp(path.join(tmpdir(), "sportstrivia-reel-"));
  const output = path.join(directory, "preview.mp4");
  const previewKey = batch.id + "/" + batch.attempts + "-" + contentHash + "-" + Date.now() + ".mp4";
  try {
    await renderQuizVideo(props, output);
    if (!matchesQuizRevision(await readDraft(prisma, quizId), contentHash)) {
      throw new Error("The draft changed during rendering. Regenerate its preview.");
    }
    const { bucket, storage } = await privateReelBucket();
    const uploaded = await storage.from(bucket).upload(previewKey, await readFile(output), {
      contentType: "video/mp4", upsert: false,
    });
    if (uploaded.error) throw new Error("The Reel preview upload failed.");
    const applied = await prisma.autopilotBatch.updateMany({
      where: leaseWhere(batch),
      data: { status: "REVIEW", previewKey, contentHash, factCheck, claimUntil: null, issue: null },
    });
    if (!applied.count) await storage.from(bucket).remove([previewKey]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function release(batch: ClaimedBatch) {
  const { quizId, approvedAt, approvedBy, contentHash, previewKey, destination, reelAt, caption } = batch;
  if (!quizId || !approvedAt || !approvedBy || !contentHash || !previewKey || !destination || !reelAt || !caption ||
      reelAt.getTime() - Date.now() < minimumLeadMs) {
    throw new Error("Approval is incomplete or the scheduled Reel time is too close.");
  }
  const [reviewer, draft, claim] = await Promise.all([
    prisma.user.findUnique({ where: { id: approvedBy }, select: { role: true } }),
    readDraft(prisma, quizId),
    prisma.autopilotBatch.findFirst({ where: leaseWhere(batch, 240000), select: { id: true } }),
  ]);
  if (!claim || reviewer?.role !== "ADMIN" || !matchesQuizRevision(draft, contentHash)) {
    throw new Error("The reviewed draft, approval, or worker lease is no longer valid.");
  }
  const publisher = await metricoolPublisher(destination);
  if (await isAutopilotPaused() || await isRestoreLocked()) throw new Error("Release paused.");
  const media = await publisher.normalizeMedia(await signedReel(previewKey, 900));
  if (reelAt.getTime() - Date.now() < minimumLeadMs) throw new Error("The scheduled Reel time is too close.");
  if (await isAutopilotPaused() || await isRestoreLocked()) throw new Error("Release paused before publication.");

  await prisma.$transaction(async tx => {
    const reviewer = await tx.user.findUnique({ where: { id: approvedBy }, select: { role: true } });
    if (reviewer?.role !== "ADMIN") throw new Error("Approval is no longer authorized.");
    const quiz = await readDraft(tx, quizId);
    if (!matchesQuizRevision(quiz, contentHash)) throw new Error("Draft changed after approval. Generate a new preview.");
    const updated = await tx.autopilotBatch.updateMany({
      where: { ...leaseWhere(batch, 60000), sitePublishedAt: null },
      data: { sitePublishedAt: new Date() },
    });
    if (!updated.count) throw new Error("Release lease changed.");
    await tx.quiz.update({ where: { id: quizId }, data: { status: "PUBLISHED", isPublished: true } });
  }, { isolationLevel: "Serializable" });

  if (await isAutopilotPaused() || await isRestoreLocked()) throw new Error("Site quiz is live. Social scheduling was paused.");
  const claimBeforeSend = await prisma.autopilotBatch.findFirst({
    where: leaseWhere(batch, 60000), select: { id: true },
  });
  if (!claimBeforeSend) throw new Error("The release lease expired before scheduling.");

  const result = await publisher.schedule(reelAt, caption + "\n\nPlay the full quiz via the link in bio.", media);
  await prisma.autopilotBatch.updateMany({
    where: leaseWhere(batch),
    data: {
      status: result.confirmed ? "SCHEDULED" : "ATTENTION",
      metricoolPostId: result.id,
      claimUntil: null,
      issue: result.confirmed ? null : "Metricool returned a post ID but did not confirm its Instagram destination and Reel media. Check the planner.",
    },
  });
}

async function updateSocialStatus() {
  const scheduled = await prisma.autopilotBatch.findMany({
    where: { status: "SCHEDULED", reelAt: { lte: new Date() } },
    orderBy: { updatedAt: "asc" }, take: 3,
  });
  for (const batch of scheduled) {
    if (!batch.destination || !batch.metricoolPostId) continue;
    try {
      const provider = await (await metricoolPublisher(batch.destination)).status(batch.metricoolPostId);
      if (provider?.status === "PUBLISHED" && provider.publicUrl) {
        const url = new URL(provider.publicUrl);
        if (url.protocol === "https:" && ["instagram.com", "www.instagram.com"].includes(url.hostname) &&
            !url.username && !url.password) {
          await prisma.autopilotBatch.updateMany({
            where: { id: batch.id, status: "SCHEDULED" },
            data: { status: "LIVE", socialUrl: url.origin + url.pathname },
          });
        }
      } else if (provider?.status === "ERROR") {
        await prisma.autopilotBatch.updateMany({
          where: { id: batch.id, status: "SCHEDULED" },
          data: { status: "ATTENTION", issue: "Instagram reported a publication error. Review the Metricool post." },
        });
      }
    } catch {
      console.error("Sportstrivia could not refresh Metricool status:", batch.id);
    }
    await prisma.autopilotBatch.updateMany({
      where: { id: batch.id, status: "SCHEDULED" }, data: { updatedAt: new Date() },
    });
  }
}

async function main() {
  if (await isRestoreLocked()) return;
  const enabled = process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED === "true";
  const heartbeat = JSON.stringify({ at: new Date().toISOString(), enabled, generatorConfigured: Boolean(process.env.OPENAI_API_KEY) });
  await prisma.appSettings.upsert({
    where: { key: "autopilot.workerHeartbeat" },
    create: { key: "autopilot.workerHeartbeat", category: "autopilot", value: heartbeat },
    update: { value: heartbeat },
  });
  if (!enabled) return;
  if (await isAutopilotPaused()) {
    await updateSocialStatus();
    return;
  }
  try {
    await enqueueCalendar();
  } catch {
    // A calendar configuration problem must not delay already-approved releases.
    console.error("Sportstrivia recurring calendar could not be processed.");
    process.exitCode = 1;
  }
  const batch = await claimBatch();
  if (!batch) {
    await updateSocialStatus();
    return;
  }
  try {
    if (batch.status === "RELEASING") await release(batch);
    else await prepare(batch);
  } catch {
    const retry = batch.status === "PREPARING" && batch.attempts < 3;
    await prisma.autopilotBatch.updateMany({
      where: leaseWhere(batch),
      data: {
        status: retry ? "QUEUED" : "ATTENTION",
        issue: batch.status === "RELEASING"
          ? "Release stopped. Check the site and Metricool before retry."
          : "Preparation did not complete. Check generation, draft validation, renderer and private storage.",
        claimUntil: null,
      },
    });
    console.error("Sportstrivia autopilot batch failed:", batch.id, batch.status);
    process.exitCode = 1;
  }
  await updateSocialStatus();
}
main().catch(() => {
  console.error("Sportstrivia autopilot worker failed before processing a batch.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
