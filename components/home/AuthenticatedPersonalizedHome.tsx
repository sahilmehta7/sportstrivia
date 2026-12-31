import { PageContainer } from "@/components/shared/PageContainer";
import type { PersonalizedHomePayload, PersonalizedHomeVariant } from "@/types/personalized-home";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  getRailReasonLabel,
  getRailTitle,
  PersonalizedContinueCard,
  PersonalizedDailyChallengePanel,
  PersonalizedHomeHero,
  PersonalizedQuizRailCard,
  PersonalizedRailSectionHeader,
  PersonalizedStarterCollectionCard,
} from "@/components/home/personalized";

type AuthenticatedPersonalizedHomeProps = {
  payload: PersonalizedHomePayload;
  variant: PersonalizedHomeVariant;
};

export function AuthenticatedPersonalizedHome({ payload, variant }: AuthenticatedPersonalizedHomeProps) {
  return (
    <main className="min-h-screen pb-24">
      <PageContainer className="space-y-8 pt-6 md:space-y-10 md:pt-10">
        <PersonalizedHomeHero
          displayName={payload.userSummary.displayName}
          currentStreak={payload.userSummary.currentStreak}
          longestStreak={payload.userSummary.longestStreak}
          variant={variant}
        />

        <PersonalizedDailyChallengePanel challenge={payload.dailyChallenge} />

        <nav aria-label="Browse by sport">
          <PersonalizedRailSectionHeader title="Browse by sport" actionHref="/topics" actionLabel="All sports" />
          {payload.sports.length > 0 && (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {payload.sports.map((sport) => (
                <li key={sport.slug}>
                  <Link
                    href={`/topics/${sport.slug}`}
                    className="surface-public flex min-h-touch items-center justify-between gap-2 px-3 py-3 text-sm font-semibold hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span className="min-w-0 break-words">{sport.name}</span>
                    <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>

        {payload.continuePlaying.length > 0 ? (
          <section>
            <PersonalizedRailSectionHeader
              title="Recently played"
              subtitle="Completed recurring quizzes from the past week."
            />

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {payload.continuePlaying.map((item) => (
                <PersonalizedContinueCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        ) : null}

        {payload.rails.map((rail) => (
          <section key={rail.railId ?? `${rail.kind}:${rail.title}`}>
            <PersonalizedRailSectionHeader title={getRailTitle(rail)} />
            <div className="flex gap-3 overflow-x-auto p-1 snap-x snap-proximity sm:grid sm:grid-cols-2 lg:grid-cols-3">
              {rail.items.map((item) => (
                <PersonalizedQuizRailCard
                  key={item.quizId}
                  item={item}
                  reasonLabel={rail.kind === "TRENDING_IN_YOUR_SPORTS" ? undefined : getRailReasonLabel(rail, item)}
                  className="w-[80%] max-w-[340px] shrink-0 snap-start sm:w-auto sm:max-w-none"
                />
              ))}
            </div>
          </section>
        ))}

        {payload.starterCollections.length > 0 ? (
          <section>
            <PersonalizedRailSectionHeader title="Starter collections" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {payload.starterCollections.map((collection) => (
                <PersonalizedStarterCollectionCard key={collection.id} collection={collection} />
              ))}
            </div>
          </section>
        ) : null}

        <div className="flex justify-center pt-2">
          <Link
            href="/quizzes"
            className="inline-flex min-h-touch items-center rounded-none border border-primary/30 px-5 text-sm font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Browse all quizzes
          </Link>
        </div>
      </PageContainer>
    </main>
  );
}
