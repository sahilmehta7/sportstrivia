import { type Metadata } from "next";
import { ShowcaseQuizCard } from "@/components/quiz/ShowcaseQuizCard";
import { getPublicQuizFilterOptions, getPublicQuizList, type PublicQuizListItem } from "@/lib/services/public-quiz.service";
import { searchTopics } from "@/lib/services/topic.service";
import { formatQuizDuration } from "@/lib/quiz-formatters";
import { validateSearchQuery } from "@/lib/validations/search.schema";
import { normalizeSportLabel } from "@/lib/sport-identity";
import { PageContainer } from "@/components/shared/PageContainer";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { Difficulty } from "@prisma/client";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Search Sports Trivia",
  robots: { index: false, follow: true, googleBot: { index: false, follow: true } },
  description: "Search and discover sports trivia quizzes by name, sport, topic, tags, and more.",
};

const linkClass = "inline-flex min-h-11 items-center px-2 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const selectClass = "control-public h-12 w-full border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const difficultyLabels: Record<Difficulty, string> = { EASY: "Easy", MEDIUM: "Medium", HARD: "Hard" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) || {};
  const getParam = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const search = validateSearchQuery(getParam("search")) ?? "";
  const rawSport = validateSearchQuery(getParam("sport"));
  const sport = rawSport ? normalizeSportLabel(rawSport) : "";
  const difficultyValue = getParam("difficulty");
  const difficulty = Object.values(Difficulty).find((value) => value === difficultyValue);
  const page = Math.min(1000000, Math.max(1, parseInt(getParam("page") || "1", 10) || 1));
  const limit = Math.min(12, Math.max(1, parseInt(getParam("limit") || "12", 10) || 12));
  const hasQuery = Boolean(search || sport || difficulty);

  function searchHref(nextPage: number = page) {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (sport) params.set("sport", sport);
    if (difficulty) params.set("difficulty", difficulty);
    if (limit !== 12) params.set("limit", String(limit));
    if (nextPage > 1) params.set("page", String(nextPage));
    return `/search?${params.toString()}`;
  }

  const [listingResult, topicResult, filterResult] = await Promise.allSettled([
    hasQuery ? getPublicQuizList({ search: search || undefined, sport: sport || undefined, difficulty, page, limit }) : null,
    search ? searchTopics({ query: search, limit: 9 }) : null,
    getPublicQuizFilterOptions(),
  ]);

  const listing = listingResult.status === "fulfilled" ? listingResult.value : null;
  const topicResults = topicResult.status === "fulfilled" ? topicResult.value : null;
  const availableSports = filterResult.status === "fulfilled" ? filterResult.value.sports : [];
  const sports = [...new Set([...availableSports, ...(sport ? [sport] : [])])].sort((a, b) => a.localeCompare(b));
  const quizFailed = listingResult.status === "rejected";
  const topicsFailed = topicResult.status === "rejected";

  return (
    <main className="min-h-screen pb-24 pt-8 sm:pt-12">
      <PageContainer className="space-y-10 sm:space-y-12">
        <header className="max-w-3xl space-y-5">
          <h1 className="font-[family-name:var(--font-barlow-condensed)] text-4xl font-bold leading-none tracking-tight sm:text-5xl lg:text-6xl">
            Search sports trivia
          </h1>
          <form key={searchHref()} role="search" aria-label="Sports trivia search" method="get" action="/search" className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="public-search-query" className="font-semibold">Search quizzes and topics</label>
              <div className="flex gap-2">
                <Input id="public-search-query" type="search" name="search" defaultValue={search} maxLength={200} placeholder="e.g. World Cup, NBA, cricket" className="control-public h-12 min-w-0 flex-1 text-base" />
                <Button type="submit" className="h-12 shrink-0 px-4"><Search aria-hidden="true" />Search</Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <label htmlFor="public-search-sport" className="text-sm font-semibold">Quiz sport</label>
                <select id="public-search-sport" name="sport" defaultValue={sport} className={selectClass}>
                  <option value="">All sports</option>
                  {sports.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <label htmlFor="public-search-difficulty" className="text-sm font-semibold">Quiz difficulty</label>
                <select id="public-search-difficulty" name="difficulty" defaultValue={difficulty ?? ""} className={selectClass}>
                  <option value="">All levels</option>
                  {Object.entries(difficultyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
            </div>
            {filterResult.status === "rejected" && <p role="status" className="text-sm text-muted-foreground">Sport options could not be loaded. You can still search by name or difficulty.</p>}
            {limit !== 12 && <input type="hidden" name="limit" value={limit} />}
            {hasQuery && <Link href="/search" className={linkClass}>Clear search</Link>}
          </form>
        </header>

        {!hasQuery ? (
          <section className="surface-public space-y-3 p-5 sm:p-6">
            <h2 className="text-xl font-bold">Find your next quiz</h2>
            <p className="text-muted-foreground">Search for a sport, player, team or competition, or explore the full library.</p>
            <div className="flex flex-wrap gap-3">
              <Button asChild><Link href="/quizzes">Browse quizzes</Link></Button>
              <Link href="/topics" className={linkClass}>Browse sports topics</Link>
            </div>
          </section>
        ) : (
          <div className="space-y-8">
            <h2 className="break-words text-2xl font-bold">{search ? `Results for “${search}”` : "Filtered quizzes"}</h2>
            {(quizFailed || topicsFailed) && (
              <section role="alert" className="surface-public space-y-2 p-4 sm:p-5">
                <h3 className="font-bold">
                  {quizFailed && (topicsFailed || !search) ? "Search is temporarily unavailable" : "Some search results are unavailable"}
                </h3>
                <p className="text-muted-foreground">
                  {quizFailed && topicsFailed ? "Quiz and topic results could not be loaded." : quizFailed ? "Quiz results could not be loaded." : "Topic results could not be loaded."}
                </p>
                <a href={searchHref()} className={linkClass}>Retry search</a>
              </section>
            )}

            {topicResults && (
              <section aria-labelledby="search-topics-heading" className="space-y-3">
                <h3 id="search-topics-heading" className="text-xl font-bold">Matching topics</h3>
                {topicResults.topics.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {topicResults.topics.map((topic) => (
                      <li key={topic.id}><Link href={`/topics/${topic.slug}`} className="control-public inline-flex min-h-11 items-center border border-border px-4 font-medium hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{topic.name}</Link></li>
                    ))}
                  </ul>
                ) : <p className="text-muted-foreground">No matching topics.</p>}
              </section>
            )}

            {listing && (
              <section aria-labelledby="search-quizzes-heading" className="space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 id="search-quizzes-heading" className="text-xl font-bold">Matching quizzes</h3>
                  <p role="status" className="text-sm tabular-nums text-muted-foreground">{listing.pagination.total.toLocaleString()} {listing.pagination.total === 1 ? "quiz" : "quizzes"}</p>
                </div>
                {listing.quizzes.length > 0 ? (
                  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {listing.quizzes.map((quiz: PublicQuizListItem) => (
                      <li key={quiz.id} className="min-w-0">
                        <ShowcaseQuizCard
                          id={quiz.id}
                          title={quiz.title}
                          badgeLabel={quiz.sport ? normalizeSportLabel(quiz.sport) : "Quiz"}
                          metaPrimaryLabel="Duration"
                          metaPrimaryValue={formatQuizDuration(quiz.duration)}
                          metaSecondaryLabel="Attempts"
                          metaSecondaryValue={`${quiz._count.attempts.toLocaleString()} attempts`}
                          metaTertiaryLabel="Difficulty"
                          metaTertiaryValue={difficultyLabels[quiz.difficulty]}
                          coverImageUrl={quiz.descriptionImageUrl}
                          href={`/quizzes/${quiz.slug}`}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="surface-public space-y-2 p-5 sm:p-6">
                    {listing.pagination.total > 0 ? (
                      <>
                        <p className="font-semibold">No quizzes on this page.</p>
                        <Link href={searchHref(1)} className={linkClass}>Back to first page</Link>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold">No matching quizzes.</p>
                        <p className="text-muted-foreground">Try a different term or broaden your filters.</p>
                        <Link href="/quizzes" className={linkClass}>Browse quizzes</Link>
                      </>
                    )}
                  </div>
                )}
                {listing.pagination.pages > 1 && page <= listing.pagination.pages && (
                  <nav aria-label="Quiz search pages" className="flex flex-wrap items-center justify-center gap-3">
                    {page > 1 && <Link href={searchHref(page - 1)} className={linkClass}>Previous page</Link>}
                    <span className="text-sm tabular-nums text-muted-foreground">Page {page} of {listing.pagination.pages}</span>
                    {page < listing.pagination.pages && <Link href={searchHref(page + 1)} className={linkClass}>Next page</Link>}
                  </nav>
                )}
              </section>
            )}
          </div>
        )}
      </PageContainer>
    </main>
  );
}
