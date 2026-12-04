"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth-helpers";
import { assertRestoreUnlocked } from "@/lib/services/restore-lock.service";
import { isAutopilotPaused, matchesQuizRevision, readDraft } from "@/lib/autopilot/batches";
import { instagramDestination } from "@/lib/autopilot/publishing";

const idSchema = z.string().regex(/^[a-z0-9]{10,40}$/);
const captionSchema = z.string().trim().min(5).max(1800);
const previewHashSchema = z.string().regex(/^[a-f0-9]{64}$/);

export async function setAutopilotPaused(form: FormData) {
  const admin = await requireAdmin();
  const paused = z.enum(["true", "false"]).parse(form.get("paused"));
  await prisma.appSettings.upsert({
    where: { key: "autopilot.paused" },
    create: { key: "autopilot.paused", category: "autopilot", value: paused, updatedBy: admin.id },
    update: { value: paused, updatedBy: admin.id },
  });
  revalidatePath("/admin/autopilot");
}

export async function regenerateAutopilotPreview(form: FormData) {
  await requireAdmin();
  await assertRestoreUnlocked();
  const id = idSchema.parse(form.get("batchId"));
  await prisma.autopilotBatch.updateMany({
    where: { id, status: { in: ["REVIEW", "ATTENTION"] }, sitePublishedAt: null, metricoolPostId: null },
    data: {
      status: "QUEUED", attempts: 0, claimUntil: null, contentHash: null, previewKey: null, issue: null,
      approvedAt: null, approvedBy: null, reelAt: null, caption: null, destination: null,
    },
  });
  revalidatePath("/admin/autopilot");
}

export async function revokeAutopilotApproval(form: FormData) {
  await requireAdmin();
  const id = idSchema.parse(form.get("batchId"));
  await prisma.autopilotBatch.updateMany({
    where: { id, status: "APPROVED", sitePublishedAt: null },
    data: {
      status: "REVIEW", approvedAt: null, approvedBy: null, reelAt: null, caption: null, destination: null,
    },
  });
  revalidatePath("/admin/autopilot");
}

export async function approveAutopilotBatch(form: FormData) {
  const admin = await requireAdmin();
  await assertRestoreUnlocked();
  if (await isAutopilotPaused()) throw new Error("Autopilot is paused.");
  const id = idSchema.parse(form.get("batchId"));
  const contentHash = previewHashSchema.parse(form.get("contentHash"));
  const previewKey = z.string().min(1).max(255).parse(form.get("previewKey"));
  const expectedDestination = z.string().min(3).parse(form.get("destination"));
  const caption = captionSchema.parse(form.get("caption"));
  const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).parse(form.get("reelAt"));
  const reelAt = new Date(localTime + ":00+05:30");
  const lead = reelAt.getTime() - Date.now();
  const normalized = Number.isFinite(lead)
    ? new Date(reelAt.getTime() + 330 * 60000).toISOString().slice(0, 16)
    : null;
  if (normalized !== localTime || lead < 30 * 60000 || lead > 72 * 60 * 60000) {
    throw new Error("Choose a valid IST time between 30 minutes and 72 hours from now.");
  }
  if (form.get("reviewed") !== "yes") throw new Error("Review the facts, Reel, caption and destination first.");
  const target = instagramDestination();
  if (!target || target.key !== expectedDestination) throw new Error("The Instagram destination changed.");

  await prisma.$transaction(async tx => {
    const batch = await tx.autopilotBatch.findUnique({ where: { id } });
    if (!batch?.quizId || batch.previewKey !== previewKey || batch.status !== "REVIEW" || batch.contentHash !== contentHash) {
      throw new Error("This preview is no longer eligible for approval.");
    }
    if (!matchesQuizRevision(await readDraft(tx, batch.quizId), contentHash)) {
      throw new Error("The draft changed. Regenerate its preview before approving.");
    }
    const start = new Date(localTime.slice(0, 10) + "T00:00:00+05:30");
    const end = new Date(start.getTime() + 24 * 60 * 60000);
    const daily = await tx.autopilotBatch.count({
      where: { destination: target.key, approvedAt: { not: null }, reelAt: { gte: start, lt: end } },
    });
    if (daily >= 3) throw new Error("This Instagram account already has three approved Reels for that day.");
    await tx.autopilotBatch.update({
      where: { id },
      data: { status: "APPROVED", approvedBy: admin.id, approvedAt: new Date(), reelAt, caption, destination: target.key },
    });
  }, { isolationLevel: "Serializable" });
  revalidatePath("/admin/autopilot");
}
