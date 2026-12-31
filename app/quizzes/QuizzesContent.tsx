"use client";

import Link from "next/link";
import { normalizeSportLabel } from "@/lib/sport-identity";
import { ShowcaseQuizCard } from "@/components/quiz/ShowcaseQuizCard";
import type { CatalogueQuiz } from "@/lib/services/public-quiz.service";
import { QuizCardRail } from "@/components/quiz/QuizCardRail";
import { formatQuizDuration } from "@/lib/quiz-formatters";

type CardItem = Omit<CatalogueQuiz, "description">;

interface QuizzesContentProps {
  quizzes: CardItem[];
  filtered?: boolean;
  sportRails?: Array<{ sport: string; total: number; items: CardItem[] }>;
}

function buildSportRails(quizzes: CardItem[]) {
  const grouped = new Map<string, CardItem[]>();

  for (const quiz of quizzes) {
    const key = normalizeSportLabel(quiz.sport);
    const list = grouped.get(key) ?? [];
    list.push(quiz);
    grouped.set(key, list);
  }

  return Array.from(grouped.entries())
    .sort((a, b) => {
      if (a[0] === "Mixed") return 1;
      if (b[0] === "Mixed") return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([sport, items]) => ({ sport, items, total: items.length }));
}

export function QuizzesContent({ quizzes, filtered = false, sportRails: previewRails }: QuizzesContentProps) {
  const sportRails = filtered && quizzes.length ? [{ sport: "Results", items: quizzes, total: quizzes.length }] : previewRails ?? buildSportRails(quizzes);
  return (
    <section className="space-y-12">
      <h2 className="font-[family-name:var(--font-barlow-condensed)] text-3xl font-bold tracking-tight sm:text-4xl">
        {filtered ? "Quiz results" : "Browse by sport"}
      </h2>

      {!filtered && <Link href="/quizzes?page=1" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Browse all quizzes</Link>}
      {sportRails.length > 0 ? (
        <div className="space-y-10">
          {sportRails.map(({ sport, items, total }) => {
            const cards = items.map((quiz) => (
              <div key={quiz.id} className={filtered ? "min-w-0" : "w-[min(78vw,20rem)]"}>
                <ShowcaseQuizCard
                  id={quiz.id}
                  title={quiz.title}
                  badgeLabel={normalizeSportLabel(quiz.sport)}
                  metaPrimaryLabel="Duration"
                  metaPrimaryValue={formatQuizDuration(quiz.duration)}
                  metaSecondaryLabel="Attempts"
                  metaSecondaryValue={`${(quiz._count?.attempts ?? 0).toLocaleString()} attempts`}
                  metaTertiaryLabel="Difficulty"
                  metaTertiaryValue={quiz.difficulty || "MEDIUM"}
                  coverImageUrl={quiz.descriptionImageUrl}
                  href={`/quizzes/${quiz.slug}`}
                />
              </div>
            ));
            const header = (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="font-[family-name:var(--font-barlow-condensed)] text-2xl font-bold tracking-tight sm:text-3xl">{sport}</h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="text-sm tabular-nums text-muted-foreground">{items.length < total ? `Showing ${items.length} of ${total}` : total} quiz{total === 1 ? "" : "zes"}</span>
                  {!filtered && sport !== "Mixed" && (
                    <Link href={`/quizzes?sport=${encodeURIComponent(sport)}`} className="text-sm font-semibold underline underline-offset-4">View all {sport} quizzes</Link>
                  )}
                </div>
              </div>
            );
            return (
              <section key={sport} className="space-y-4">
                {filtered ? (
                  <>{header}<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{cards}</div></>
                ) : (
                  <QuizCardRail label={`${sport} quizzes`} header={header}>{cards}</QuizCardRail>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-[320px] items-center justify-center border-2 border-dashed border-foreground/10 bg-muted/5 p-10 text-center">
          <p className="text-base text-muted-foreground">
            No quizzes found.
          </p>
        </div>
      )}
    </section>
  );
}
