CREATE TYPE "AutopilotStatus" AS ENUM ('QUEUED', 'PREPARING', 'REVIEW', 'APPROVED', 'RELEASING', 'SCHEDULED', 'LIVE', 'ATTENTION');

CREATE TABLE "AutopilotBatch" (
    "id" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "status" "AutopilotStatus" NOT NULL DEFAULT 'QUEUED',
    "input" JSONB NOT NULL,
    "quizId" TEXT,
    "previewKey" TEXT,
    "contentHash" TEXT,
    "factCheck" JSONB,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "reelAt" TIMESTAMP(3),
    "caption" TEXT,
    "destination" TEXT,
    "claimUntil" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sitePublishedAt" TIMESTAMP(3),
    "metricoolPostId" TEXT,
    "socialUrl" TEXT,
    "issue" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AutopilotBatch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AutopilotBatch_requestKey_key" ON "AutopilotBatch"("requestKey");
CREATE UNIQUE INDEX "AutopilotBatch_quizId_key" ON "AutopilotBatch"("quizId");
CREATE INDEX "AutopilotBatch_status_createdAt_idx" ON "AutopilotBatch"("status", "createdAt");

-- This table is server-only, including when deployed to Supabase public schema.
ALTER TABLE "AutopilotBatch" ENABLE ROW LEVEL SECURITY;
