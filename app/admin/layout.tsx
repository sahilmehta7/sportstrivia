import React from "react";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/auth-helpers";
import { AdminShell } from "@/components/admin/AdminShell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const userIsAdmin = await isAdmin();

  if (!userIsAdmin) {
    redirect("/auth/unauthorized");
  }

  const navigation = [
    { name: "Dashboard", href: "/admin/dashboard", icon: "LayoutDashboard" as const },
    {
      name: "Content",
      href: "/admin/content",
      icon: "FileText" as const,
      children: [
        { name: "Quizzes", href: "/admin/quizzes", icon: "FileQuestion" as const },
        { name: "Questions", href: "/admin/questions", icon: "HelpCircle" as const },
        { name: "Topics", href: "/admin/topics", icon: "FolderTree" as const },
        { name: "Collections", href: "/admin/collections", icon: "Layers" as const },
        { name: "Daily Games", href: "/admin/daily", icon: "Trophy" as const },
        { name: "Grids", href: "/admin/grids", icon: "ListOrdered" as const },
      ],
    },
    { name: "Users", href: "/admin/users", icon: "Users" as const },
    {
      name: "Gamification",
      href: "/admin/gamification",
      icon: "Trophy" as const,
      children: [
        { name: "Levels", href: "/admin/gamification/levels", icon: "ListOrdered" as const },
        { name: "Tiers", href: "/admin/gamification/tiers", icon: "Medal" as const },
      ],
    },
    {
      name: "Utilities",
      href: "/admin/utilities",
      icon: "Wrench" as const,
      children: [
        { name: "Backups", href: "/admin/backups", icon: "DatabaseBackup" as const },
        { name: "Autopilot", href: "/admin/autopilot", icon: "History" as const },
        { name: "AI Tasks", href: "/admin/ai-tasks", icon: "History" as const },
        { name: "AI Quiz Generator", href: "/admin/ai-quiz", icon: "Sparkles" as const },
        { name: "Import Quiz", href: "/admin/import", icon: "Upload" as const },
        { name: "Import Grid", href: "/admin/grids/import", icon: "Upload" as const },
        { name: "Import Topics", href: "/admin/topics/import", icon: "FolderInput" as const },
      ],
    },
    { name: "Settings", href: "/admin/settings", icon: "Settings" as const },
  ];

  return <AdminShell navigation={navigation}>{children}</AdminShell>;
}
