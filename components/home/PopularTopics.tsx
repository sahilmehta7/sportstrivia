import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getTopTopics } from "@/lib/services/home-page.service";
import { PageContainer } from "@/components/shared/PageContainer";

export async function PopularTopics() {
  const topTopics = await getTopTopics();
  if (!topTopics.length) return null;

  return (
    <section className="py-12 sm:py-16">
      <PageContainer className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-[family-name:var(--font-barlow-condensed)] text-3xl font-bold tracking-tight sm:text-4xl">
            Featured sports
          </h2>
          <Link href="/topics" className="inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            All sports topics <ChevronRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {topTopics.map((topic) => (
            <li key={topic.id}>
              <Link href={`/topics/${topic.slug}`} className="surface-public group flex min-h-24 items-center justify-between gap-3 p-4 transition-colors hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-lg font-bold group-hover:underline">{topic.name}</h3>
                  <p className="text-sm tabular-nums text-muted-foreground">{topic.quizCount.toLocaleString()} {topic.quizCount === 1 ? "quiz" : "quizzes"}</p>
                </div>
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </PageContainer>
    </section>
  );
}
