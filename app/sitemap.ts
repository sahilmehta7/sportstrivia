import { publishedQuizWhere } from "@/lib/quiz-availability";
import type { MetadataRoute } from "next";
import { prisma } from "@/lib/db";
import { getCanonicalUrl } from "@/lib/next-seo-config";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Never replace a valid sitemap with a partial one after a database error.
  const published = publishedQuizWhere;
  const select = { slug: true, updatedAt: true } as const;
  const [quizzes, topics, grids, collections] = await Promise.all([
    prisma.quiz.findMany({ where: published, select }),
    prisma.topic.findMany({ where: { indexEligible: true }, select }),
    prisma.gridQuiz.findMany({ where: { status: "PUBLISHED" }, select }),
    prisma.collection.findMany({
      where: { status: "PUBLISHED", quizzes: { some: { quiz: published } } },
      select,
    }),
  ]);
  const staticPaths = ["/", "/quizzes", "/grids", "/topics",
    ...(collections.length ? ["/collections"] : [])];
  const entries = (path: string, rows: Array<{ slug: string; updatedAt: Date }>) =>
    rows.map(({ slug, updatedAt }) => ({
      url: getCanonicalUrl(`${path}/${slug}`),
      lastModified: updatedAt,
    }));
  return [
    ...staticPaths.map(path => ({ url: getCanonicalUrl(path) })),
    ...entries("/quizzes", quizzes),
    ...entries("/topics", topics),
    ...entries("/grids", grids),
    ...entries("/collections", collections),
  ];
}
