import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { PageContainer } from "@/components/shared/PageContainer";

const sports = [
  { name: "Cricket", description: "Tests, ODIs, T20s and the players who shaped them." },
  { name: "Football", description: "Clubs, World Cups, European competitions and legends." },
  { name: "Tennis", description: "Grand Slams, rivalries and champions." },
  { name: "Basketball", description: "NBA history, great teams and unforgettable seasons." },
];

export function QuickStartArena() {
  return (
    <section className="py-10 sm:py-16">
      <PageContainer className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-[family-name:var(--font-barlow-condensed)] text-3xl font-bold tracking-tight sm:text-4xl">Choose a sport</h2>
          <Link href="/topics" className="font-semibold underline underline-offset-4">All sports</Link>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {sports.map(({ name, description }) => (
            <li key={name}>
              <Link href={`/quizzes?sport=${name}`} className="surface-public group flex h-full min-h-36 flex-col gap-2 p-5 transition-colors hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                <h3 className="text-xl font-bold group-hover:underline">{name}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
                <ArrowRight aria-hidden="true" className="mt-auto size-5" />
              </Link>
            </li>
          ))}
        </ul>
      </PageContainer>
    </section>
  );
}
