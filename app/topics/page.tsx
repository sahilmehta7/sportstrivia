import type { Metadata } from "next";
import { Suspense } from "react";
import { getRootTopics, getFeaturedTopics } from "@/lib/services/topic.service";
import { TopicsContent } from "@/components/topics/TopicsContent";
import { PageContainer } from "@/components/shared/PageContainer";

export const metadata: Metadata = {
  title: "Sports Topics - Explore by Category",
  description: "Browse sports trivia quizzes by topic. Explore football, cricket, basketball, tennis, and more. Find quizzes on your favorite sports and topics.",
  keywords: ["sports topics", "sports categories", "trivia topics", "sports quizzes", "football trivia", "cricket trivia"],
  openGraph: {
    title: "Sports Topics - Explore by Category",
    description: "Browse sports trivia quizzes by topic. Explore football, cricket, basketball, tennis, and more. Find quizzes on your favorite sports and topics.",
    type: "website",
    url: "/topics",
  },
  twitter: {
    card: "summary_large_image",
    title: "Sports Topics - Explore by Category",
    description: "Browse sports trivia quizzes by topic. Explore football, cricket, basketball, tennis, and more.",
  },
  alternates: {
    canonical: "/topics",
  },
};

// Route segment config
export const dynamic = 'auto';
export const revalidate = 3600; // Revalidate every hour

type RootTopic = Awaited<ReturnType<typeof getRootTopics>>[number];

function toTopicItem(topic: RootTopic) {
  return {
    id: topic.id,
    title: topic.name,
    description: topic.description,
    href: `/topics/${topic.slug}`,
    quizCount: topic._count.quizTopicConfigs,
  };
}

async function TopicsData() {
  const [featured, topics] = await Promise.all([
    getFeaturedTopics(6),
    getRootTopics(),
  ]);

  return <TopicsContent featured={featured.map(toTopicItem)} topics={topics.map(toTopicItem)} />;
}

function TopicsFallback() {
  return (
    <div className="pb-16 pt-8 sm:pt-12" aria-busy="true" aria-label="Loading sports topics">
      <PageContainer className="space-y-8 sm:space-y-12">
        <div className="space-y-3">
          <div className="h-14 w-60 max-w-full animate-pulse bg-muted" />
          <div className="h-5 w-96 max-w-full animate-pulse bg-muted" />
          <div className="h-12 w-96 max-w-full animate-pulse bg-muted" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }, (_, index) => (
            <div key={index} className="surface-public min-h-28 animate-pulse bg-muted" />
          ))}
        </div>
      </PageContainer>
    </div>
  );
}

export default function TopicsPage() {
  return (
    <Suspense fallback={<TopicsFallback />}>
      <TopicsData />
    </Suspense>
  );
}
