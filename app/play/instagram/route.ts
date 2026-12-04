import { instagramDestination } from "@/lib/autopilot/publishing";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

async function latestLiveQuiz() {
  const target = instagramDestination();
  if (!target) return null;
  try {
    const rows = await prisma.$queryRaw<Array<{ slug: string }>>`
      SELECT q.slug
      FROM "AutopilotBatch" b
      JOIN "Quiz" q ON q.id = b."quizId"
      WHERE b.status = 'LIVE' AND b.destination = ${target.key} AND b."reelAt" <= NOW()
        AND q.status = 'PUBLISHED' AND q."isPublished"
      ORDER BY b."reelAt" DESC, b.id DESC
      LIMIT 1
    `;
    return rows[0]?.slug ?? null;
  } catch {
    // Keep the permanent bio link usable during a database or migration outage.
    console.error("Could not resolve the latest Sportstrivia Instagram quiz.");
    return null;
  }
}

export async function GET(request: Request) {
  const slug = await latestLiveQuiz();
  const destination = new URL(slug ? "/quizzes/" + encodeURIComponent(slug) : "/quizzes", request.url);
  destination.search = new URLSearchParams({
    utm_source: "instagram",
    utm_medium: "organic_social",
    utm_campaign: "quiz_reels",
    utm_content: slug ?? "bio",
  }).toString();
  return new Response(null, { status: 302, headers: { Location: destination.href, "Cache-Control": "no-store" } });
}
