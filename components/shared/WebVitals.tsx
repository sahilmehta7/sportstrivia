"use client";

import { useReportWebVitals } from "next/web-vitals";
import { trackEvent } from "@/lib/analytics";

function pageGroup(path: string) {
  if (path === "/") return "home";
  if (/^\/quizzes\/[^/]+\/play\/?$/.test(path)) return "quiz_play";
  if (/^\/quizzes\/[^/]+\/results\/[^/]+\/?$/.test(path)) return "quiz_results";
  const match = /^\/(topics|quizzes|collections|daily|search|leaderboard)(\/[^/]+)?\/?$/.exec(path);
  return match ? match[1] + (match[2] ? "_detail" : "") : null;
}

// These metrics describe the document navigation, even if the client router has since moved.
function report({ name, value }: { name: string; value: number }) {
  if (!["LCP", "INP", "CLS", "TTFB", "FCP"].includes(name) || !Number.isFinite(value) || value < 0) return;
  const navigation = performance.getEntriesByType?.("navigation")[0];
  if (!navigation) return;
  const group = pageGroup(new URL(navigation.name).pathname);
  if (!group) return;
  trackEvent("web_vital", {
    metric_name: name,
    landing_group: group,
    value: Math.round(value * (name === "CLS" ? 1000 : 1)),
    metric_unit: name === "CLS" ? "thousandths" : "ms",
    non_interaction: true,
  });
}

export function WebVitals() {
  useReportWebVitals(report);
  return null;
}
