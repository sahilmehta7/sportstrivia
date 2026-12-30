import { PageContainer } from "@/components/shared/PageContainer";

export function FeaturedQuizzesSkeleton() {
  return (
    <div className="py-10 sm:py-16" aria-busy="true" aria-label="Loading featured quizzes">
      <PageContainer className="space-y-4">
        <div className="h-10 w-52 max-w-full animate-pulse bg-muted" />
        <div className="flex gap-8 overflow-hidden">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="surface-public h-64 w-[min(78vw,20rem)] shrink-0 animate-pulse bg-muted" />
          ))}
        </div>
      </PageContainer>
    </div>
  );
}
