"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gamepad2, Compass, Trophy, User } from "lucide-react";
import { cn } from "@/lib/utils";

const navLinks = [
  { href: "/quizzes", label: "Play", icon: Gamepad2 },
  { href: "/topics", label: "Explore", icon: Compass },
  { href: "/leaderboard", label: "Rank", icon: Trophy },
  { href: "/profile/me", label: "Me", icon: User },
];

export function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background safe-area-bottom lg:hidden">
      <div className="grid min-h-16 grid-cols-4">
        {navLinks.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : active ? "location" : undefined}
              className={cn(
                "flex min-h-16 flex-col items-center justify-center gap-1 border-t-2 px-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active ? "border-primary bg-muted text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="size-5" />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
