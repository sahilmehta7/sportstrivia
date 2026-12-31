"use client";

import { useEffect, useState } from "react";
import { draftKey, readDraft } from "@/lib/quiz-draft";
import { quizAvailability } from "@/lib/quiz-availability";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AttemptLimitCheckResult } from "@/lib/services/attempt-limit.service";

interface StartQuizButtonProps {
  userId?: string;
  quiz: {
    id?: string;
    slug: string;
    isPublished: boolean;
    status: string;
    startTime: Date | string | null;
    endTime: Date | string | null;
  };
  isSignedIn: boolean;
  now: Date;
  attemptLimit: AttemptLimitCheckResult | null;
  bestAttemptId: string | null;
}

const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function StartQuizButton({ userId, quiz, isSignedIn, now, attemptLimit, bestAttemptId }: StartQuizButtonProps) {
  const key = isSignedIn && userId && quiz.id ? draftKey(userId, quiz.id) : null;
  const [resumeKey, setResumeKey] = useState<string | null>(null);
  useEffect(() => {
    const draft = key && readDraft(key);
    setResumeKey(draft ? key : null);
    if (!draft) return;
    const timer = setTimeout(() => setResumeKey(null), draft.expires - Date.now());
    return () => clearTimeout(timer);
  }, [key]);
  const resume = key && resumeKey === key;
  const playPath = `/quizzes/${quiz.slug}/play`;
  let message: string | null = null;
  let href = playPath;
  let label = resume ? "Resume quiz" : "Play quiz";

  const availability = quizAvailability(quiz, now);
  if (availability === "unpublished") {
    message = "This quiz is not published.";
  } else if (availability === "upcoming" && quiz.startTime) {
    message = `Opens ${dateTime.format(new Date(quiz.startTime))} UTC.`;
  } else if (availability === "expired") {
    message = "This quiz has ended.";
  } else if (!resume && attemptLimit?.isLimitReached) {
    message = attemptLimit.resetAt
      ? `You've used all your attempts. Attempts reset ${dateTime.format(new Date(attemptLimit.resetAt))} UTC.`
      : "You've used all your attempts.";
  }

  if (message) {
    href = bestAttemptId ? `/quizzes/${quiz.slug}/results/${bestAttemptId}` : "/quizzes";
    label = bestAttemptId ? "View best result" : "Browse quizzes";
  } else if (!isSignedIn) {
    href = `/auth/signin?callbackUrl=${encodeURIComponent(playPath)}`;
    label = "Sign in to play";
  }

  return (
    <div className="space-y-3">
      <Button asChild variant="athletic" size="lg" className="w-full sm:w-auto">
        <Link href={href}>
          {label}
          <ArrowRight aria-hidden="true" className="h-5 w-5" />
        </Link>
      </Button>
      {message ? (
        <p className="text-sm text-muted-foreground" role="status">{message}</p>
      ) : resume ? (
        <p className="text-sm text-muted-foreground">Continue in this tab without using another attempt.</p>
      ) : attemptLimit ? (
        <p className="text-sm text-muted-foreground">
          {attemptLimit.remainingBeforeStart} of {attemptLimit.max} attempts remaining. Starting uses an attempt.
        </p>
      ) : null}
    </div>
  );
}
