"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageContainer } from "@/components/shared/PageContainer";

interface TopicItem {
  id: string;
  title: string;
  description: string | null;
  href: string;
  quizCount?: number;
}

interface TopicsContentProps {
  featured: TopicItem[];
  topics: TopicItem[];
}

function TopicGrid({ title, topics }: { title: string; topics: TopicItem[] }) {
  if (!topics.length) return null;

  return (
    <section className="space-y-4">
      <h2 className="font-[family-name:var(--font-barlow-condensed)] text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {topics.map((topic) => {
          const count = topic.quizCount ?? 0;
          return (
            <li key={topic.id} className="min-w-0">
              <Link
                href={topic.href}
                className="surface-public group flex h-full min-h-28 items-start gap-3 p-4 transition-colors hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:p-5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h3 className="text-lg font-bold leading-snug tracking-tight group-hover:underline">{topic.title}</h3>
                  <p className="text-sm tabular-nums text-muted-foreground">
                    {count} {count === 1 ? "quiz" : "quizzes"}
                  </p>
                  {topic.description && <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{topic.description}</p>}
                </div>
                <ChevronRight aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function TopicsContent({ featured, topics }: TopicsContentProps) {
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const query = search.trim().toLowerCase();
  const featuredIds = new Set(featured.map((topic) => topic.id));
  const allTopics = [...featured, ...topics.filter((topic) => !featuredIds.has(topic.id))];
  const remaining = topics.filter((topic) => !featuredIds.has(topic.id));
  const matches = allTopics.filter((topic) =>
    topic.title.toLowerCase().includes(query) || topic.description?.toLowerCase().includes(query),
  );

  function clearSearch() {
    setSearch("");
    searchRef.current?.focus();
  }

  return (
    <div className="pb-16 pt-8 sm:pt-12">
      <PageContainer className="space-y-8 sm:space-y-12">
        <header className="space-y-5">
          <div className="max-w-3xl space-y-3">
            <h1 className="font-[family-name:var(--font-barlow-condensed)] text-4xl font-bold leading-none tracking-tight sm:text-5xl lg:text-6xl">Sports topics</h1>
            <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
              Browse players, teams, competitions, records and history by sport, or explore the <Link href="/quizzes" className="font-medium text-foreground underline underline-offset-4">quiz library</Link>.
            </p>
          </div>
          <div className="flex max-w-lg items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden="true" className="absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                type="search"
                aria-label="Search sports topics"
                placeholder="Search sports"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="control-public h-12 pl-10 text-base"
              />
            </div>
            {search && <button type="button" onClick={clearSearch} className="min-h-12 shrink-0 px-2 text-sm font-semibold underline underline-offset-4">Clear search</button>}
          </div>
        </header>

        {query ? (
          <div className="space-y-4">
            <p role="status" className="text-sm text-muted-foreground">
              {matches.length ? `${matches.length} matching ${matches.length === 1 ? "sport" : "sports"}` : "No sports match your search. Try a different term."}
            </p>
            <TopicGrid title="Search results" topics={matches} />
          </div>
        ) : (
          <>
            <TopicGrid title="Featured sports" topics={featured} />
            <TopicGrid title={featured.length ? "More sports" : "All sports topics"} topics={remaining} />
            {!allTopics.length && <p className="text-muted-foreground">No sports topics are available yet.</p>}
          </>
        )}
      </PageContainer>
    </div>
  );
}
