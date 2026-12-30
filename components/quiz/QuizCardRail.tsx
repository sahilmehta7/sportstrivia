"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function QuizCardRail({
  label,
  header,
  children,
}: {
  label: string;
  header?: ReactNode;
  children: ReactNode;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  function updateControls() {
    const rail = railRef.current;
    if (!rail) return;
    setCanScrollLeft(rail.scrollLeft > 1);
    setCanScrollRight(rail.scrollLeft < rail.scrollWidth - rail.clientWidth - 1);
  }

  useEffect(() => {
    const rail = railRef.current;
    const content = contentRef.current;
    if (!rail || !content) return;
    updateControls();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateControls);
      return () => window.removeEventListener("resize", updateControls);
    }
    const observer = new ResizeObserver(updateControls);
    observer.observe(rail);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  function scroll(direction: -1 | 1) {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollBy({
      left: direction * Math.max(rail.clientWidth * 0.85, 280),
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <div className="min-w-0 space-y-3">
      {(header || canScrollLeft || canScrollRight) && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">{header}</div>
          {(canScrollLeft || canScrollRight) && (
            <div className="flex shrink-0 items-center gap-1">
              <Button type="button" variant="outline" size="icon" className="rounded-none" disabled={!canScrollLeft} aria-label={`Scroll ${label} left`} onClick={() => scroll(-1)}>
                <ChevronLeft aria-hidden="true" className="size-5" />
              </Button>
              <Button type="button" variant="outline" size="icon" className="rounded-none" disabled={!canScrollRight} aria-label={`Scroll ${label} right`} onClick={() => scroll(1)}>
                <ChevronRight aria-hidden="true" className="size-5" />
              </Button>
            </div>
          )}
        </div>
      )}
      <div
        ref={railRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={updateControls}
        className="overflow-x-auto p-1 pb-3 snap-x snap-proximity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div ref={contentRef} className="flex w-max min-w-full gap-5 [&>*]:shrink-0 [&>*]:snap-start">
          {children}
        </div>
      </div>
    </div>
  );
}
