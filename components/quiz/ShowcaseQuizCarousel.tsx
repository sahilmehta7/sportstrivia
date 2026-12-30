"use client";

import { ShowcaseQuizCard } from "./ShowcaseQuizCard";
import { cn } from "@/lib/utils";
import { QuizCardRail } from "./QuizCardRail";

interface CarouselItem {
  id: string;
  title: string;
  badgeLabel?: string;
  durationLabel?: string;
  playersLabel?: string;
  difficultyLabel?: string;
  metaPrimaryLabel?: string;
  metaPrimaryValue?: string;
  metaSecondaryLabel?: string;
  metaSecondaryValue?: string;
  metaTertiaryLabel?: string;
  metaTertiaryValue?: string;
  accent?: string;
  coverImageUrl?: string | null;
  href?: string;
}

interface ShowcaseQuizCarouselProps {
  items: CarouselItem[];
  className?: string;
}

export function ShowcaseQuizCarousel({ items, className }: ShowcaseQuizCarouselProps) {
  return (
    <div className={cn("min-w-0 w-full", className)}>
      <QuizCardRail label="Featured quizzes">
        {items.map((item, index) => (
          <div key={item.id} className="w-[min(78vw,20rem)]">
            <ShowcaseQuizCard {...item} priority={index < 3} />
          </div>
        ))}
      </QuizCardRail>
    </div>
  );
}
