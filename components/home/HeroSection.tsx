import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/shared/PageContainer";

export function HeroSection() {
  return (
    <section className="border-b border-border bg-background py-12 sm:py-20 lg:py-28">
      <PageContainer>
        <div className="max-w-4xl space-y-6">
          <h1 className="font-[family-name:var(--font-barlow-condensed)] text-5xl font-bold leading-[0.96] tracking-tight sm:text-7xl lg:text-8xl">
            Sports trivia for real fans
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
            Test your knowledge of iconic matches, legendary players and sporting history. Find your next quiz, from cricket to football and beyond.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button asChild size="lg" className="rounded-none bg-accent text-accent-foreground hover:bg-accent/90">
              <Link href="/quizzes">Explore quizzes <ArrowRight aria-hidden="true" className="size-5" /></Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="rounded-none">
              <Link href="/auth/signin">Sign in</Link>
            </Button>
          </div>
        </div>
      </PageContainer>
    </section>
  );
}
