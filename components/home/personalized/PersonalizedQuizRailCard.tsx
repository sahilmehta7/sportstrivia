import type { PersonalizedHomeQuizItem } from "@/types/personalized-home";
import { ShowcaseQuizCard } from "@/components/quiz/ShowcaseQuizCard";

type PersonalizedQuizRailCardProps = {
  item: PersonalizedHomeQuizItem;
  reasonLabel?: string;
  className?: string;
};

export function PersonalizedQuizRailCard({ item, reasonLabel, className }: PersonalizedQuizRailCardProps) {
  const durationLabel = item.estimatedDuration
    ? `${Math.max(1, Math.ceil(item.estimatedDuration / 60))} min`
    : undefined;
  const difficultyLabel = item.difficulty.charAt(0) + item.difficulty.slice(1).toLowerCase().replaceAll("_", " ");

  return (
    <ShowcaseQuizCard
      id={item.quizId}
      title={item.title}
      metaPrimaryLabel="Duration"
      metaPrimaryValue={durationLabel}
      metaTertiaryLabel="Difficulty"
      metaTertiaryValue={difficultyLabel}
      contextLabel={reasonLabel}
      coverImageUrl={item.coverImageUrl}
      href={`/quizzes/${item.slug}`}
      className={className}
    />
  );
}
