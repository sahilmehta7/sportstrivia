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
      <div className="border-y border-border bg-muted/30">
        <Suspense fallback={<FeaturedQuizzesSkeleton />}>
          <FeaturedQuizzes />
        </Suspense>
      </div>

      <Suspense fallback={<PopularTopicsSkeleton />}>
        <PopularTopics />
      </Suspense>

      {/* Process & Methodology */}
      <HowItWorks />

      {/* Secondary Features */}
      <Features />

      {/* Final Conversion */}
      <FinalCTA />
    </div>
  );
}
