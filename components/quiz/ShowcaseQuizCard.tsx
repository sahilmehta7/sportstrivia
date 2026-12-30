import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { ArrowRight, Clock, Users, Zap } from "lucide-react";

interface ShowcaseQuizCardProps {
  id: string;
  title: string;
  badgeLabel?: string;
  metaPrimaryLabel?: string;
  metaPrimaryValue?: string;
  metaSecondaryLabel?: string;
  metaSecondaryValue?: string;
  metaTertiaryLabel?: string;
  metaTertiaryValue?: string;
  /** @deprecated Use metaPrimaryValue. */
  durationLabel?: string;
  /** @deprecated Use metaSecondaryValue. */
  playersLabel?: string;
  /** @deprecated Use metaTertiaryValue. */
  difficultyLabel?: string;
  contextLabel?: string;
  /** @deprecated Covers and neutral surfaces replace decorative accent backgrounds. */
  accent?: string;
  coverImageUrl?: string | null;
  /** @deprecated This card links to quiz details, not an attempt. */
  ctaLabel?: string;
  className?: string;
  href?: string;
  priority?: boolean;
}

export function ShowcaseQuizCard({
  id,
  title,
  badgeLabel,
  metaPrimaryLabel,
  metaPrimaryValue,
  metaSecondaryLabel,
  metaSecondaryValue,
  metaTertiaryLabel,
  metaTertiaryValue,
  durationLabel,
  playersLabel,
  difficultyLabel,
  contextLabel,
  coverImageUrl,
  className,
  href,
  priority = false,
}: ShowcaseQuizCardProps) {
  const stats = [
    { label: metaPrimaryLabel ?? "Duration", value: metaPrimaryValue ?? durationLabel, icon: Clock },
    { label: metaSecondaryLabel ?? "Players", value: metaSecondaryValue ?? playersLabel, icon: Users },
    { label: metaTertiaryLabel ?? "Difficulty", value: metaTertiaryValue ?? difficultyLabel, icon: Zap },
  ].filter(({ value }) => Boolean(value));

  return (
    <Link
      href={href || `/quizzes/${id}`}
      className={cn(
        "surface-public group relative flex h-full min-w-0 flex-col overflow-hidden transition-colors hover:border-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    >
      {coverImageUrl && (
        <div className="relative aspect-video w-full overflow-hidden border-b border-border bg-muted">
          <Image
            src={coverImageUrl}
            alt=""
            fill
            priority={priority}
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            className="object-cover"
          />
        </div>
      )}

      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <div className="space-y-2">
          {(badgeLabel || contextLabel) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-muted-foreground">
              {badgeLabel && <span>{badgeLabel}</span>}
              {contextLabel && <span className="text-foreground">{contextLabel}</span>}
            </div>
          )}
          <h3 className="font-[family-name:var(--font-barlow-condensed)] text-2xl font-bold leading-tight tracking-tight group-hover:underline">{title}</h3>
          {stats.length > 0 && (
            <ul className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:text-sm text-muted-foreground">
              {stats.map(({ label, value, icon: Icon }) => (
                <li key={label} className="flex items-center gap-1.5">
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="sr-only">{label}: </span><span>{value}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <span className="mt-auto flex items-center gap-2 text-sm font-semibold">
          View quiz <ArrowRight aria-hidden="true" className="size-4" />
        </span>
      </div>
    </Link>
  );
}
