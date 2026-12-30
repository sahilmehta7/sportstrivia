import { ShowcaseQuizCarousel } from "@/components/quiz/ShowcaseQuizCarousel";
import { getFeaturedQuizzes } from "@/lib/services/home-page.service";
import { formatQuizDuration } from "@/lib/quiz-formatters";
import { PageContainer } from "@/components/shared/PageContainer";

export async function FeaturedQuizzes() {
  const quizzes = await getFeaturedQuizzes();
  if (!quizzes.length) return null;

  return (
    <section className="py-10 sm:py-16">
      <PageContainer className="space-y-4">
        <h2 className="font-[family-name:var(--font-barlow-condensed)] text-3xl font-bold tracking-tight sm:text-4xl">Featured quizzes</h2>
        <ShowcaseQuizCarousel items={quizzes.map((quiz) => ({
          id: quiz.id,
          title: quiz.title,
          metaPrimaryLabel: "Duration",
          metaPrimaryValue: formatQuizDuration(quiz.duration),
          metaSecondaryLabel: "Attempts",
          metaSecondaryValue: `${(quiz._count?.attempts ?? 0).toLocaleString()} attempts`,
          coverImageUrl: quiz.descriptionImageUrl,
          href: `/quizzes/${quiz.slug || quiz.id}`,
        }))} />
      </PageContainer>
    </section>
  );
}
