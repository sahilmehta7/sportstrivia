import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { generateQuizMetaTags } from "@/lib/seo-utils";
import { formatQuizDuration } from "@/lib/quiz-formatters";
import { Star, Clock, Trophy, ListChecks, ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/lib/auth-helpers";
import { getAttemptLimitStatus } from "@/lib/services/attempt-limit.service";
import { JsonLdScript } from "next-seo";
import { getCanonicalUrl } from "@/lib/next-seo-config";
import { PageContainer } from "@/components/shared/PageContainer";
import { StartQuizButton } from "./start-quiz-button";
import { ShareQuizButton } from "./share-quiz-button";
import { QuizCommentsSection } from "./QuizCommentsSection";
import { getCachedQuiz, getCachedQuizStats, getCachedLeaderboard } from "@/lib/quiz-cache";
import { getQuizSchema } from "@/lib/schema-utils";

interface QuizDetailPageProps {
  params: Promise<{ slug: string }>;
}

const allowedImageHosts = [
  "images.unsplash.com",
  "lh3.googleusercontent.com",
  "api.dicebear.com",
  "upload.wikimedia.org",
];

function getValidImageUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname.endsWith(".supabase.co")) return url;
    return allowedImageHosts.includes(parsed.hostname) ? url : null;
  } catch {
    return null;
  }
}

function ensureArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

async function getRelatedQuizzes(quizId: string, sport: string | null, topicIds: string[]) {
  if (!sport && !topicIds.length) return [];
  const sports = sport && ["football", "soccer"].includes(sport.toLowerCase()) ? ["Football", "Soccer"] : sport ? [sport] : [];
  try {
    return await prisma.quiz.findMany({
      where: {
        id: { not: quizId },
        isPublished: true,
        status: "PUBLISHED",
        OR: [
          ...sports.map(name => ({ sport: { equals: name, mode: "insensitive" as const } })),
          ...(topicIds.length ? [{ topicConfigs: { some: { topicId: { in: topicIds } } } }] : []),
        ],
      },
      orderBy: [{ title: "asc" }, { id: "asc" }],
      select: { slug: true, title: true },
      take: 6,
    });
  } catch {
    // Related content must not make the primary quiz unavailable.
    return [];
  }
}

export const dynamic = 'auto';

// Revalidate page execution every 5 minutes, though inner data has its own cache controls
export const revalidate = 300;

export async function generateStaticParams() {
  try {
    const quizzes = await prisma.quiz.findMany({
      where: { isPublished: true, status: "PUBLISHED" },
      select: { slug: true, _count: { select: { attempts: true } } },
      take: 1000,
    });
    const topQuizzes = quizzes.sort((a, b) => b._count.attempts - a._count.attempts).slice(0, 100);
    return topQuizzes.map((quiz) => ({ slug: quiz.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: QuizDetailPageProps): Promise<Metadata> {
  const { slug } = await params;

  // Use cached fetcher
  const quiz = await getCachedQuiz(slug);

  if (!quiz || !quiz.isPublished || quiz.status !== "PUBLISHED") {
    return {
      title: "Quiz not found",
      description: "The requested quiz could not be found.",
      robots: { index: false, follow: true, googleBot: { index: false, follow: true } },
    };
  }

  const heroImageUrl = getValidImageUrl(quiz.descriptionImageUrl);
  const meta = generateQuizMetaTags(quiz);
  const canonicalUrl = getCanonicalUrl(`/quizzes/${quiz.slug}`);

  return {
    title: meta.title,
    description: meta.description,
    keywords: meta.keywords,
    openGraph: {
      title: meta.ogTitle,
      description: meta.ogDescription,
      type: "website",
      url: canonicalUrl,
      ...(heroImageUrl ? { images: [{ url: heroImageUrl }] } : {}),
    },
    twitter: {
      card: heroImageUrl ? "summary_large_image" : "summary",
      title: meta.ogTitle,
      description: meta.ogDescription,
      ...(heroImageUrl ? { images: [heroImageUrl] } : {}),
    },
    alternates: { canonical: canonicalUrl },
  };
}

export default async function QuizDetailPage({ params }: QuizDetailPageProps) {
  const { slug } = await params;

  // 1. Fetch the main quiz definition (Cached)
  const quiz = await getCachedQuiz(slug);
  const user = await getCurrentUser();
  const isAdmin = user?.role === "ADMIN";

  if (!quiz || (!isAdmin && (!quiz.isPublished || quiz.status !== "PUBLISHED"))) {
    notFound();
  }

  // 2. Parallelize all secondary data fetching
  // - Stats (reviews/users) -> Cached short term
  // - Leaderboard -> Cached short term
  // - User specific status -> Dynamic (uncached)
  const now = new Date();
  const [stats, leaderboard, attemptLimitStatus] = await Promise.all([
    getCachedQuizStats(quiz.id),
    getCachedLeaderboard(quiz.id, quiz.recurringType),
    (async () => {
      if (!user || !quiz.maxAttemptsPerUser) return null;
      return getAttemptLimitStatus(prisma, {
        userId: user.id,
        quiz: {
          id: quiz.id,
          maxAttemptsPerUser: quiz.maxAttemptsPerUser,
          attemptResetPeriod: quiz.attemptResetPeriod,
        },
        referenceDate: now,
      });
    })()
  ]);

  const { recentReviews } = stats;
  const sidebarLeaderboard = leaderboard;

  const heroImageUrl = getValidImageUrl(quiz.descriptionImageUrl);
  const topicConfigs = ensureArray(quiz.topicConfigs);
  const isGrid = quiz.playMode === "GRID_3X3";
  const poolSize = quiz._count.questionPool;
  const questionCount = isGrid ? 9 : quiz.questionSelectionMode === "TOPIC_RANDOM"
    ? topicConfigs.reduce((sum, config) => sum + config.questionCount, 0)
    : quiz.questionSelectionMode === "POOL_RANDOM" && quiz.questionCount
      ? Math.min(quiz.questionCount, poolSize)
      : poolSize;
  const questionCountLabel = quiz.questionSelectionMode === "TOPIC_RANDOM" && !isGrid
    ? `Up to ${questionCount}`
    : String(questionCount);
  const durationLabel = isGrid ? "Grid" : formatQuizDuration(quiz.timePerQuestion || 60);
  const badgeLabel = (topicConfigs[0] as any)?.topic?.name ?? quiz.sport ?? quiz.difficulty ?? "Quiz";
  const badgeTopicSlug = (topicConfigs[0] as any)?.topic?.slug ?? null;

  const isLimitReached = attemptLimitStatus?.isLimitReached ?? false;

  // 3. Conditional Fetch: Only fetch best attempt if limit is reached (Dynamic)
  let bestAttemptId: string | null = null;
  if (isLimitReached && user) {
    const bestAttempt = await prisma.quizAttempt.findFirst({
      where: { userId: user.id, quizId: quiz.id, completedAt: { not: null }, isPracticeMode: false },
      orderBy: [{ totalPoints: "desc" }, { score: "desc" }, { completedAt: "desc" }],
      select: { id: true },
    });
    bestAttemptId = bestAttempt?.id ?? null;
  }

  const averageRating = typeof quiz.averageRating === "number" ? quiz.averageRating : 0;
  const totalReviews = typeof quiz.totalReviews === "number" ? quiz.totalReviews : quiz._count?.reviews ?? 0;
  const quizUrl = getCanonicalUrl(`/quizzes/${quiz.slug}`) || `/quizzes/${quiz.slug}`;
  const sportName = quiz.sport?.trim().toLowerCase();
  const matchedSportTopic = sportName
    ? topicConfigs.find((config: any) => config?.topic?.name?.trim()?.toLowerCase() === sportName)
    : null;
  const sportUrl = matchedSportTopic?.topic?.slug ? getCanonicalUrl(`/topics/${matchedSportTopic.topic.slug}`) : undefined;
  const quizSchema = getQuizSchema({
    id: quiz.id,
    title: quiz.title,
    slug: quiz.slug,
    description: quiz.description,
    sport: quiz.sport,
    sportUrl,
    difficulty: quiz.difficulty,
    duration: quiz.duration,
    passingScore: 0,
    descriptionImageUrl: heroImageUrl,
    averageRating,
    totalReviews,
    createdAt: quiz.createdAt,
    updatedAt: quiz.updatedAt,
    topicConfigs: topicConfigs.map((config: any) => ({
      topic: {
        name: config?.topic?.name ?? "",
        slug: config?.topic?.slug,
      },
    })),
  });
  const relatedTopics = topicConfigs.map(config => config.topicId);
  const relatedQuizzes = quiz.isPublished && quiz.status === "PUBLISHED"
    ? await getRelatedQuizzes(quiz.id, quiz.sport, relatedTopics)
    : [];
  return (
    <>
      <JsonLdScript scriptKey={`quiz-jsonld-${quiz.id}`} data={quizSchema} />

      <main className="relative min-h-screen pt-12 pb-24 lg:pt-20">
        <PageContainer>
          <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Link href="/" className="hover:text-foreground">Home</Link><span aria-hidden="true">/</span>
            <Link href="/quizzes" className="hover:text-foreground">Sports Quizzes</Link><span aria-hidden="true">/</span>
            <span aria-current="page">{quiz.title}</span>
          </nav>
          <div className="flex flex-col lg:flex-row gap-12 lg:gap-16">

            {/* Main Content Area */}
            <div className="flex-1 space-y-12">

              {/* Header Card */}
              <div className="relative group">
                {/* Hero Image for Mobile */}
                {heroImageUrl && (
                  <div className="relative mb-8 w-full aspect-video overflow-hidden rounded-lg border border-border/60 bg-card lg:hidden">
                    <div className="h-full w-full overflow-hidden relative">
                      <Image src={heroImageUrl} alt={quiz.title} fill className="object-cover" priority sizes="100vw" />
                      <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-transparent" />
                    </div>
                  </div>
                )}

                <div className="space-y-6">
                  <div className="flex flex-wrap items-center gap-3">
                    {badgeTopicSlug ? (
                      <Link
                        href={`/topics/${badgeTopicSlug}`}
                        className="inline-flex items-center gap-2 rounded-sm border border-foreground/15 bg-background px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-foreground transition-colors hover:border-foreground/40"
                      >
                        {badgeLabel}
                      </Link>
                    ) : (
                      <div className="inline-flex items-center gap-2 rounded-sm border border-foreground/15 bg-background px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-foreground">
                        {badgeLabel}
                      </div>
                    )}
                    {totalReviews > 0 && (
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Star className="h-4 w-4 fill-current text-primary" aria-hidden="true" />
                        <span className="text-sm font-semibold">{averageRating.toFixed(1)}/5</span>
                        <span className="text-sm">({totalReviews} {totalReviews === 1 ? "review" : "reviews"})</span>
                      </div>
                    )}
                  </div>

                  <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-tight">
                    {quiz.title}
                  </h1>

                  {quiz.description && (
                    <p className="max-w-2xl text-base text-muted-foreground leading-relaxed sm:text-lg">
                      {quiz.description}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/60 bg-card p-4 sm:min-w-[140px] sm:p-6">
                      <Clock className="mb-1 h-4 w-4 text-secondary sm:mb-2 sm:h-5 sm:w-5" />
                      <p className="text-sm text-muted-foreground">{isGrid ? "Play mode" : "Default time per question"}</p>
                      <p className="text-xl font-black tracking-tighter sm:text-2xl">{durationLabel}</p>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/60 bg-card p-4 sm:min-w-[140px] sm:p-6">
                      <ShieldCheck className="mb-1 h-4 w-4 text-primary sm:mb-2 sm:h-5 sm:w-5" />
                      <p className="text-sm text-muted-foreground">Difficulty</p>
                      <p className="text-xl font-black tracking-tighter uppercase sm:text-2xl">{quiz.difficulty}</p>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/60 bg-card p-4 sm:min-w-[140px] sm:p-6">
                      <ListChecks className="mb-1 h-4 w-4 text-accent sm:mb-2 sm:h-5 sm:w-5" />
                      <p className="text-sm text-muted-foreground">{isGrid ? "Cells" : "Questions"}</p>
                      <p className="text-xl font-bold tracking-tight sm:text-2xl">{questionCountLabel}</p>
                    </div>
                  </div>

                  <div className="flex flex-col items-start gap-4 pt-2 sm:flex-row">
                    <StartQuizButton
                      userId={isGrid ? undefined : user?.id}
                      quiz={{ id: quiz.id, slug: quiz.slug, isPublished: quiz.isPublished,
                        status: quiz.status, startTime: quiz.startTime, endTime: quiz.endTime }}
                      isSignedIn={Boolean(user?.id)}
                      now={now}
                      attemptLimit={attemptLimitStatus}
                      bestAttemptId={bestAttemptId}
                    />
                    <ShareQuizButton title={quiz.title} url={quizUrl} />
                  </div>
                </div>
              </div>

            </div>

            {/* Sidebar Controls */}
            <aside className="w-full lg:w-[400px] space-y-8">

              {/* Desktop Hero Image Container */}
              {heroImageUrl && (
                <div className="relative hidden lg:block aspect-square overflow-hidden rounded-lg border border-border/60 bg-card shadow-sm">
                  <div className="h-full w-full overflow-hidden relative">
                    <Image src={heroImageUrl} alt={quiz.title} fill className="object-cover" sizes="(max-width: 1024px) 100vw, 400px" />
                    <div className="absolute inset-0 bg-gradient-to-t from-background/40 to-transparent" />
                  </div>
                </div>
              )}

              {/* Sidebar Leaderboard */}
              <div className="rounded-lg border border-border/60 bg-card p-6 sm:p-8 space-y-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Trophy className="h-5 w-5 text-primary" />
                    <h2 className="text-sm font-black uppercase tracking-[0.2em]">Quiz Leaders</h2>
                  </div>
                </div>

                <div className="space-y-3">
                  {sidebarLeaderboard.length === 0 && (
                    <p className="text-sm text-muted-foreground">No leaderboard results yet.</p>
                  )}
                  {sidebarLeaderboard.map((player, idx) => (
                    <div key={idx} className="flex items-center justify-between rounded-md border border-border/60 bg-background p-4">
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-sm border border-border/60 bg-muted/40 flex items-center justify-center text-[10px] font-black text-muted-foreground">#{idx + 1}</div>
                        <p className="text-xs font-black uppercase truncate max-w-[120px]">{player.name}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-black tracking-widest text-primary">{player.score.toLocaleString()}</p>
                        <p className="text-[8px] font-bold text-muted-foreground uppercase">PTS</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </aside>
          </div>

          {relatedQuizzes.length > 0 && (
            <section className="mt-12 space-y-4" aria-labelledby="related-quizzes-heading">
              <h2 id="related-quizzes-heading" className="text-2xl font-bold">Related sports quizzes</h2>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {relatedQuizzes.map(related => (
                  <li key={related.slug}>
                    <Link href={`/quizzes/${related.slug}`} className="block rounded-lg border border-border bg-card p-4 font-semibold hover:text-primary">
                      {related.title}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href="/quizzes" className="text-sm font-semibold text-primary">Explore all sports quizzes</Link>
            </section>
          )}
          <div className="pt-12">
            <QuizCommentsSection
              quizSlug={quiz.slug}
              quizTitle={quiz.title}
              reviews={recentReviews}
            />
          </div>
        </PageContainer>
      </main>
    </>
  );
}
