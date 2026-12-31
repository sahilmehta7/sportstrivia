import Link from "next/link";
import { ChevronRight } from "lucide-react";

type TopicIdentity = { name: string; slug: string };
type Breadcrumb = { name: string; url: string };

export function getTopicBreadcrumbs(topic: TopicIdentity & { parent?: TopicIdentity | null }): Breadcrumb[] {
  return [
    { name: "Home", url: "/" },
    { name: "Sports topics", url: "/topics" },
    ...(topic.parent && topic.parent.slug !== "sports" && topic.parent.slug !== topic.slug
      ? [{ name: topic.parent.name, url: `/topics/${topic.parent.slug}` }]
      : []),
    { name: topic.name, url: `/topics/${topic.slug}` },
  ];
}

export function TopicBreadcrumbs({ breadcrumbs }: { breadcrumbs: Breadcrumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {breadcrumbs.map((crumb, index) => (
          <li key={crumb.url} className="flex min-w-0 items-center gap-2">
            {index > 0 && <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
            {index === breadcrumbs.length - 1 ? (
              <span aria-current="page" className="break-words font-semibold text-foreground">{crumb.name}</span>
            ) : (
              <Link href={crumb.url} className="inline-flex min-h-11 items-center break-words hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{crumb.name}</Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
