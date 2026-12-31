import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import Link from "next/link";
import { BadgeCelebrationWrapper } from "@/components/quiz/results/BadgeCelebrationWrapper";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { XCircle, Trophy } from "lucide-react";
import { ResultsShareButton } from "@/components/quiz/ResultsShareButton";
import { PointsReward } from "@/components/shared/PointsReward";
import type { PointsBreakdown } from "@/components/shared/PointsReward.types";
import { cn } from "@/lib/utils";
import {
  QuizResultsLayout,
  QuizResultsHeader,
  QuizResultsSummary,
  QuizResultsStatsGrid,
  QuizResultsSection,
  QuizResultsActions,
  QuizResultsReviewButton as _QuizResultsReviewButton,
} from "@/components/quiz/results";
import { PerformanceInsightsWrapper as PerformanceInsights } from "@/components/quiz/results/PerformanceInsightsWrapper";
import { EntranceAnimation } from "@/components/quiz/results/EntranceAnimation";

import { QuizResultsLeaderboardData, LeaderboardSkeleton } from "@/components/quiz/results/QuizResultsLeaderboardData";
import { Suspense } from "react";
import { UserProgressSection, UserProgressSkeleton } from "@/components/quiz/results/UserProgressSection";
import { ReviewSection, ReviewSectionSkeleton } from "@/components/quiz/results/ReviewSection";

import { AnswerReview } from "@/components/quiz/results/AnswerReview";
import { GridResultsPage } from "@/components/grid/GridResultsPage";

export const metadata = { robots: { index: false, follow: true, googleBot: { index: false, follow: true } } };

interface QuizResultsPageProps {
  params: Promise<{ slug: string; attemptId: string }>;
  searchParams?: Promise<Record<string, string | string[]>>;
}


// Server-side reward renderer using the showcase PointsReward component
function PointsRewardServer({ points, breakdown }: { points: number; breakdown: PointsBreakdown[] }) {
  return (
    <div className="mb-8">
      <PointsReward
        points={points}
        reason=""
        category="quiz"
        variant="inline"
        size="md"
        breakdown={breakdown}
      />
    </div>
  );
}

export default async function QuizResultsPage({
  params,
  searchParams,
}: QuizResultsPageProps) {
  const { slug, attemptId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const freshParam = resolvedSearchParams?.fresh;
  const isFresh =
    Array.isArray(freshParam) ? freshParam.some((value) => value === "1") : freshParam === "1";
  const session = await auth();

  if (!session?.user) {
    notFound();
  }

  // Get the quiz attempt with all details
  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      quiz: true,
      user: {
        select: {
          id: true,
          name: true,
          image: true,
        },
      },
      userAnswers: {
        include: {
          question: {
            select: {
              id: true,
              questionText: true,
              questionImageUrl: true,
              explanation: true,
              explanationImageUrl: true,
              explanationVideoUrl: true,
              timeLimit: true,
              answers: {
                where: { isCorrect: true },
                select: {
                  id: true,
                  answerText: true,
                  answerImageUrl: true,
                },
              },
            },
          },
          answer: {
            select: {
              id: true,
              answerText: true,
              answerImageUrl: true,
            },
          },
        },
        orderBy: {
          createdAt: "asc",
        },
      },
    },
  });

  if (!attempt || attempt.userId !== session.user.id) {
    notFound();
  }

  if (!attempt.completedAt) {
    notFound();
  }

  if (attempt.quiz.slug !== slug) {
    notFound();
  }

  // Build quiz-specific leaderboard (top 10) with recurring aggregation support
  // This is now handled by QuizResultsLeaderboardData server component for better performance
  // and Suspensification

  // Compute breakdown for reward component - moved before to ensure available
  const attemptAny = attempt as any;
  const perQuestionPoints = (attemptAny.userAnswers || []).reduce((sum: number, ua: any) => sum + (ua.totalPoints || 0), 0);
  const completionBonus = Number(attemptAny.quiz?.completionBonus || 0);
  const completionPart = Math.max(0, Math.min((attempt.totalPoints || 0) - perQuestionPoints, completionBonus));
  const breakdown: PointsBreakdown[] = [
    { label: "Speed + Accuracy", points: perQuestionPoints, icon: "⚡🎯" },
    ...(completionPart > 0 ? [{ label: "Completion Bonus", points: completionPart, icon: "🏆" }] : []),
  ];

  // Check if answers should be revealed
  const now = new Date();
  const revealAnswers =
    attempt.completedAt &&
    (!attempt.quiz.answersRevealTime ||
      attempt.quiz.answersRevealTime <= now);

  const summaryData = {
    quizTitle: attempt.quiz.title,
    userName: attempt.user?.name || "Anonymous",
    userImage: attempt.user?.image,
    correctAnswers: attempt.correctAnswers || 0,
    totalQuestions: attempt.totalQuestions,
    totalPoints: attempt.totalPoints || 0,
    timeSpentSeconds: attempt.totalTimeSpent || 0,
    passed: attempt.passed ?? false,
    longestStreak: attempt.longestStreak || 0,
    averageResponseTimeSeconds: attempt.averageResponseTime || 0,
  };

  return (
    <>
      {resolvedSearchParams?.badges && <BadgeCelebrationWrapper />}
      <QuizResultsLayout>
        <EntranceAnimation className="space-y-10">

          <div className="flex flex-col items-center space-y-8">
            <QuizResultsHeader
              title="Quiz Results"
              subtitle={attempt.quiz.title}
              className="text-center"
            />

            {isFresh && (
              <div className="rounded-sm border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                Quiz completed! Summary ready below.
              </div>
            )}

            {(attempt.quiz as any).playMode === "GRID_3X3" ? (
              <GridResultsPage
                quizTitle={attempt.quiz.title}
                quizSlug={slug}
                attemptId={attemptId}
                score={attempt.score || 0}
                totalQuestions={9}
                gridConfig={((attempt.quiz as any).playConfig as any) || { rows: [], cols: [] }}
                answers={attempt.selectedQuestionIds.map(questionId => {
                  const answer = attempt.userAnswers.find(ua => ua.questionId === questionId);
                  return answer ? {
                    questionId: answer.questionId,
                    questionText: answer.question.questionText,
                    isCorrect: answer.isCorrect,
                    textAnswer: answer.textAnswer,
                    basePoints: answer.basePoints,
                    totalPoints: answer.totalPoints || 0,
                  } : null;
                })}
                user={{
                  name: attempt.user?.name || "Anonymous",
                  image: attempt.user?.image
                }}
              />
            ) : (
              <>
                <QuizResultsSummary
                  data={summaryData}
                  confetti
                  className="w-full max-w-2xl"
                  footer={
                    <div className="flex flex-col items-center gap-3">
                      <Badge
                        variant={attempt.passed ? "default" : "destructive"}
                        className={cn(
                          "scale-110 px-4 py-1.5 text-sm",
                          attempt.passed
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-rose-500/15 text-rose-700 dark:text-rose-400",
                        )}
                      >
                        {attempt.passed ? (
                          <>
                            <Trophy className="mr-1.5 h-4 w-4" />
                            Passed
                          </>
                        ) : (
                          <>
                            <XCircle className="mr-1.5 h-4 w-4" />
                            Failed
                          </>
                        )}
                      </Badge>
                    </div>
                  }
                />

                <QuizResultsStatsGrid data={summaryData} className="w-full max-w-4xl" />

                <div className="w-full max-w-4xl">
                  <PerformanceInsights userAnswers={attempt.userAnswers.map(({ id, isCorrect, timeSpent, question }) => ({
                    id, isCorrect, timeSpent, question: { questionText: question.questionText },
                  }))} />
                </div>
              </>
            )}

            <div className="grid w-full gap-8 lg:grid-cols-2">
              <QuizResultsSection
                title="Points & Progress"
                className="h-full"
              >
                <div className="space-y-8">
                  <div className="space-y-4">
                    <p className="text-xs uppercase tracking-widest text-slate-500 dark:text-white/60">
                      Total points earned
                    </p>
                    <PointsRewardServer points={attempt.totalPoints || 0} breakdown={breakdown} />
                  </div>
                  <Suspense fallback={<UserProgressSkeleton />}>
                    <UserProgressSection userId={session.user.id} />
                  </Suspense>
                </div>
              </QuizResultsSection>

              <div className="flex h-full flex-col justify-center gap-6 rounded-md border border-border/60 bg-card p-6">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Next Steps</h3>
                <QuizResultsActions
                  className="flex-col items-stretch gap-3"
                  primaryAction={
                    <ResultsShareButton
                      quizTitle={attempt.quiz.title}
                      quizSlug={slug}
                      userName={attempt.user?.name || "Anonymous"}
                      score={attempt.score || 0}
                      correctAnswers={attempt.correctAnswers || 0}
                      totalQuestions={attempt.totalQuestions}
                      totalPoints={attempt.totalPoints || 0}
                      timeSpent={attempt.totalTimeSpent || 0}
                    >
                      <span className="w-full">Share result</span>
                    </ResultsShareButton>
                  }
                  secondaryAction={
                    <Button asChild variant="outline" size="default" className="w-full">
                      <Link href="/quizzes">Browse quizzes</Link>
                    </Button>
                  }
                  extraActions={
                    <Suspense fallback={<ReviewSectionSkeleton />}>
                      <ReviewSection
                        userId={session.user.id}
                        quizId={attempt.quiz.id}
                        quizSlug={slug}
                        quizTitle={attempt.quiz.title}
                      />
                    </Suspense>
                  }
                />
              </div>
            </div>
          </div>

          <Tabs defaultValue="answers" className="space-y-4">
            <TabsList className="mx-auto flex w-full max-w-xs justify-center gap-2 rounded-sm border border-border/60 bg-card p-1">
              <TabsTrigger value="answers">Answer review</TabsTrigger>
              <TabsTrigger value="leaderboard">Leaderboard</TabsTrigger>
            </TabsList>

            <TabsContent value="leaderboard">
              <Suspense fallback={<LeaderboardSkeleton />}>
                <QuizResultsLeaderboardData
                  quizId={attempt.quiz.id}
                  recurringType={attempt.quiz.recurringType}
                />
              </Suspense>
            </TabsContent>

            <TabsContent value="answers">
              <AnswerReview answers={attempt.userAnswers} revealAnswers={revealAnswers} />
            </TabsContent>
          </Tabs>
        </EntranceAnimation>
      </QuizResultsLayout>
    </>
  );
}
