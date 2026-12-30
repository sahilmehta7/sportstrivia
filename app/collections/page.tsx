import type { Metadata } from "next";
import { PageContainer } from "@/components/shared/PageContainer";
import { CollectionRail } from "@/components/collections/CollectionRail";
import { listPublishedCollections } from "@/lib/services/collection.service";

export const metadata: Metadata = {
  title: "Collections | Sports Trivia",
  description: "Browse curated sports trivia collections and continue your quiz journeys.",
  alternates: { canonical: "/collections" },
};

export default async function CollectionsPage() {
  const payload = await listPublishedCollections({
    page: 1,
    limit: 24,
  });

  return (
    <main className="min-h-screen pb-24">
      <PageContainer className="pt-6 md:pt-12">
        <header className="mb-6 space-y-2">
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Sports Quiz Collections</h1>
          <p className="text-muted-foreground">
            Explore curated quizzes grouped by sport, team, tournament and challenge. Choose a collection to play through its quizzes and track your progress.
          </p>
        </header>
        {payload.collections.length > 0 ? (
          <CollectionRail title="Available collections" items={payload.collections} />
        ) : (
          <p className="text-muted-foreground">No collections are available yet.</p>
        )}
      </PageContainer>
    </main>
  );
}
