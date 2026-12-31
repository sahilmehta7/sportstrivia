import type { PersonalizedHomeVariant } from "@/types/personalized-home";
type PersonalizedHomeHeroProps = {
  displayName: string;
  currentStreak: number;
  longestStreak: number;
  variant: PersonalizedHomeVariant;
};

export function PersonalizedHomeHero({
  displayName,
  currentStreak,
  longestStreak,
  variant,
}: PersonalizedHomeHeroProps) {
  const currentStreakLabel = `${currentStreak} ${currentStreak === 1 ? "day" : "days"}`;
  const longestStreakLabel = `${longestStreak} ${longestStreak === 1 ? "day" : "days"}`;

  return (
    <header data-variant={variant} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <h1 className="min-w-0 break-words font-[family-name:var(--font-barlow-condensed)] text-3xl font-bold leading-tight sm:text-4xl">
        Welcome back, {displayName}
      </h1>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div>
          <dt className="text-muted-foreground">Current quiz streak</dt>
          <dd className="font-semibold tabular-nums">{currentStreakLabel}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Best quiz streak</dt>
          <dd className="font-semibold tabular-nums">{longestStreakLabel}</dd>
        </div>
      </dl>
    </header>
  );
}
