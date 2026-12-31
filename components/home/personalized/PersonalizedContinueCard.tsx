import type { PersonalizedHomeContinueItem } from "@/types/personalized-home";
import Image from "next/image";
import Link from "next/link";

type PersonalizedContinueCardProps = {
  item: PersonalizedHomeContinueItem;
};

export function PersonalizedContinueCard({ item }: PersonalizedContinueCardProps) {
  const quizHref = `/quizzes/${item.slug}`;
  const linkClassName = "inline-flex min-h-touch items-center px-2 text-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

  return (
    <article className="surface-public flex h-full flex-col justify-between gap-3 p-3">
      <div className="flex items-start gap-3">
        {item.coverImageUrl && (
          <div className="relative aspect-video w-20 shrink-0 overflow-hidden bg-muted">
            <Image src={item.coverImageUrl} alt="" fill className="object-cover" sizes="80px" />
          </div>
        )}
        <div className="min-w-0">
          <h3 className="text-base font-semibold leading-tight break-words">{item.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{item.lastPlayedLabel}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-border pt-1">
        <Link
          href={`${quizHref}/results/${item.id}`}
          aria-label={`View result ${item.title}`}
          className={linkClassName}
        >
          View result
        </Link>
        <Link href={quizHref} aria-label={`View quiz ${item.title}`} className={linkClassName}>
          View quiz
        </Link>
      </div>
    </article>
  );
}
