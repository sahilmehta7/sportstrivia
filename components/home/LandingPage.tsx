import { Suspense } from "react";
import { HeroSection } from "./HeroSection";
import { HowItWorks } from "./HowItWorks";
import { Features } from "./Features";
import { FinalCTA } from "./FinalCTA";
import { FeaturedQuizzes } from "./FeaturedQuizzes";
import { PopularTopics } from "./PopularTopics";
import { FeaturedQuizzesSkeleton } from "./FeaturedQuizzesSkeleton";
import { PopularTopicsSkeleton } from "./PopularTopicsSkeleton";
import { QuickStartArena } from "./QuickStartArena";
import { GridDailyWidgetWrapper } from "@/components/grid/GridDailyWidgetWrapper";

export function LandingPage() {
  return (
    <div className="relative flex min-h-screen min-w-0 flex-col overflow-x-clip overflow-y-hidden bg-background">
      {/* Hero Section */}
      <HeroSection />

      {/* Quick Start Arena - High Engagement */}
      <QuickStartArena />

      {/* Daily Tactical Grid Spotlight */}
      <Suspense fallback={null}>
        <GridDailyWidgetWrapper />
      </Suspense>

      {/* Featured Content Sections */}
      <section className="py-24 bg-muted/30">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Suspense fallback={<FeaturedQuizzesSkeleton />}>
            <FeaturedQuizzes />
          </Suspense>
        </div>
      </section>

      <section className="py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Suspense fallback={<PopularTopicsSkeleton />}>
            <PopularTopics />
          </Suspense>
        </div>
      </section>

      {/* Process & Methodology */}
      <HowItWorks />

      {/* Secondary Features */}
      <Features />

      {/* Final Conversion */}
      <FinalCTA />
    </div>
  );
}
