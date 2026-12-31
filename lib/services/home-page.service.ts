import { cache } from "react";
import { prisma } from "@/lib/db";
import type { FeaturedQuizSummary } from "@/types/home";
import { getFeaturedTopics } from "@/lib/services/topic.service";

export const getFeaturedQuizzes = cache(async (): Promise<FeaturedQuizSummary[]> => {
  const quizzes = await prisma.quiz.findMany({
    where: {
      isFeatured: true,
      isPublished: true,
      status: "PUBLISHED",
    },
    select: {
      id: true,
      slug: true,
      title: true,
      duration: true,
      isFeatured: true,
      descriptionImageUrl: true,
      _count: {
        select: {
          attempts: true,
        },
      },
    },
    orderBy: [
      { updatedAt: "desc" },
      { createdAt: "desc" },
    ],
    take: 6,
  });

  return quizzes satisfies FeaturedQuizSummary[];
});

export const getTopTopics = cache(async () => {
  const topics = await getFeaturedTopics(6);
  return topics.map((topic) => ({
    id: topic.id,
    name: topic.name,
    slug: topic.slug,
    quizCount: topic._count.quizTopicConfigs,
  }));
});
