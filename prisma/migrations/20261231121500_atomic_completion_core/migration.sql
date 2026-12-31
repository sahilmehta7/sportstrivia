-- Nullable markers: existing completions may have missing or partial legacy effects.
-- Do not infer or backfill their status without reconciliation.
ALTER TABLE "QuizAttempt"
  ADD COLUMN "coreEffectsAppliedAt" TIMESTAMP(3),
  ADD COLUMN "completionBonusAwarded" INTEGER;
