ALTER TABLE "QuizAttempt"
  ADD COLUMN "pendingEffects" JSONB,
  ADD COLUMN "effectsDueAt" TIMESTAMP(3),
  ADD COLUMN "effectsTries" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "QuizAttempt_effectsDueAt_idx" ON "QuizAttempt" ("effectsDueAt");
