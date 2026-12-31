import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { PersonalizedHomeDailyChallenge } from "@/types/personalized-home";

type PersonalizedDailyChallengePanelProps = {
  challenge: PersonalizedHomeDailyChallenge | null;
};

export function PersonalizedDailyChallengePanel({ challenge }: PersonalizedDailyChallengePanelProps) {
  if (!challenge) {
    return (
      <section className="surface-public p-4 sm:p-5" aria-label="Daily challenge">
        <h2 className="text-xl font-bold">Daily challenge</h2>
        <p className="mt-1 text-sm text-muted-foreground">No puzzle is available today yet.</p>
      </section>
    );
  }

  const guessesUsed = challenge.guessCount ?? 0;
  let actionLabel = "Play now";
  let statusLabel = `${challenge.maxGuesses} guesses available`;

  if (challenge.isCompleted) {
    actionLabel = "View result";
    statusLabel = challenge.solved
      ? (guessesUsed > 0 ? `Solved in ${guessesUsed} of ${challenge.maxGuesses} guesses` : "Solved")
      : "Completed · Not solved";
  } else if (guessesUsed > 0) {
    actionLabel = "Continue puzzle";
    statusLabel = `${guessesUsed} of ${challenge.maxGuesses} guesses used`;
  }

  return (
    <section aria-label="Daily challenge" className="surface-public border-t-2 border-t-primary p-4 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted-foreground">Today’s daily challenge · #{challenge.gameNumber}</p>
          <h2 className="mt-1 font-[family-name:var(--font-barlow-condensed)] text-3xl font-bold leading-tight">
            {challenge.displayName}
          </h2>
          <p className="mt-2 text-sm text-foreground">{statusLabel}</p>
          {challenge.isCompleted && (
            <p className="mt-1 text-sm text-muted-foreground">Daily puzzle resets at midnight IST.</p>
          )}
        </div>
        <Link
          href="/daily"
          className="inline-flex min-h-touch shrink-0 items-center justify-center gap-2 bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {actionLabel}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </section>
  );
}
