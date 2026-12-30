"use client";

import { cn } from "@/lib/utils";
import { getGradientText } from "@/lib/showcase-theme";
import { ShieldCheck } from "lucide-react";

export function QuizzesPageHeader() {
  return (
    <div className="mb-6 space-y-4 text-center lg:text-left md:mb-16">
      <div className="space-y-6">
        <div className="inline-flex items-center gap-2 border border-foreground/10 px-4 py-1.5 bg-muted/30">
          <ShieldCheck className="h-4 w-4 text-accent" />
          <span className="text-[10px] font-bold uppercase tracking-[0.3em]">Verified Content</span>
        </div>
        <h1 className={cn(
          "text-4xl md:text-6xl font-bold tracking-tighter lg:text-8xl uppercase leading-[0.85] font-['Barlow_Condensed',sans-serif]",
          getGradientText("editorial")
        )}>
          SPORTS TRIVIA QUIZZES
        </h1>
        <p className="max-w-xl mx-auto lg:mx-0 text-sm md:text-xl text-muted-foreground font-semibold uppercase tracking-tight leading-tight">
          Play cricket, football, tennis, basketball and other sports quizzes. Find your next challenge by sport or topic.
        </p>
      </div>
    </div>
  );
}
