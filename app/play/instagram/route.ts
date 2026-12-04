import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const batch = await prisma.autopilotBatch.findFirst({
    where: { status: "LIVE", reelAt: { lte: new Date() } },
    orderBy: { reelAt: "desc" },
    select: { quizId: true },
  });
  const quiz = batch?.quizId ? await prisma.quiz.findFirst({
    where: { id: batch.quizId, status: "PUBLISHED", isPublished: true },
    select: { slug: true },
  }) : null;
  const destination = new URL(quiz ? "/quizzes/" + encodeURIComponent(quiz.slug) : "/quizzes", request.url);
  destination.search = new URLSearchParams({
    utm_source: "instagram",
    utm_medium: "organic_social",
    utm_campaign: "quiz_reels",
    utm_content: quiz?.slug ?? "bio",
  }).toString();
  return new Response(null, { status: 302, headers: { Location: destination.href, "Cache-Control": "no-store" } });
}
