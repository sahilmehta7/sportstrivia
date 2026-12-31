"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BackgroundTaskStatus, BackgroundTaskType, AdminBackgroundTask } from "@prisma/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { retryTask, cancelTask } from "./actions";
import { isRetryableBackgroundTask, isCancellableBackgroundTask } from "@/lib/admin/background-task-policy";

function formatTaskType(type: BackgroundTaskType): string {
    switch (type) {
        case BackgroundTaskType.AI_QUIZ_GENERATION:
            return "AI Quiz Generation";
        case BackgroundTaskType.AI_TOPIC_QUESTION_GENERATION:
            return "AI Question Generation";
        case BackgroundTaskType.AI_QUIZ_IMPORT:
            return "AI Quiz Import";
        case BackgroundTaskType.AI_TOPIC_QUESTION_IMPORT:
            return "AI Question Import";
        case BackgroundTaskType.BACKUP_CREATE:
            return "Backup Create";
        case BackgroundTaskType.BACKUP_RESTORE:
            return "Backup Restore";
        case BackgroundTaskType.TOPIC_RELATION_INFERENCE:
            return "Topic Relation Inference";
        case BackgroundTaskType.TOPIC_TYPE_AUDIT:
            return "Topic Type Audit";
        case BackgroundTaskType.TOPIC_TYPE_APPLY:
            return "Topic Type Apply";
        default:
            return (type as string).replace(/_/g, " ");
    }
}

function statusVariant(status: BackgroundTaskStatus): "default" | "secondary" | "outline" | "destructive" {
    switch (status) {
        case BackgroundTaskStatus.COMPLETED:
            return "default";
        case BackgroundTaskStatus.IN_PROGRESS:
            return "secondary";
        case BackgroundTaskStatus.PENDING:
            return "outline";
        case BackgroundTaskStatus.CANCELLED:
        case BackgroundTaskStatus.FAILED:
            return "destructive";
        default:
            return "secondary";
    }
}

interface AdminAiTasksClientProps {
    initialTasks: AdminBackgroundTask[];
}

export function AdminAiTasksClient({ initialTasks }: AdminAiTasksClientProps) {
    const router = useRouter();
    const tasks = initialTasks;
    const [isRefreshing, startRefresh] = useTransition();
    const [pendingTask, setPendingTask] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);
    const hasActiveTasks = tasks.some(task => task.status === "PENDING" || task.status === "IN_PROGRESS");

    useEffect(() => {
        if (!hasActiveTasks) return;
        const interval = setInterval(() => {
            if (document.visibilityState === "visible") router.refresh();
        }, 5000);
        return () => clearInterval(interval);
    }, [hasActiveTasks, router]);

    async function runTaskAction(task: AdminBackgroundTask, action: "retry" | "cancel") {
        if (pendingTask) return;
        setPendingTask(task.id);
        setFeedback(null);
        try {
            const result = await (action === "retry"
                ? retryTask(task.id, task.attempt)
                : cancelTask(task.id, task.attempt));
            setFeedback({
                kind: "success",
                message: action === "retry"
                    ? `${task.label}: retry queued (attempt ${result.attempt}).`
                    : `${task.label}: task cancelled.`,
            });
        } catch {
            setFeedback({
                kind: "error",
                message: `Could not ${action} ${task.label}. The task may have changed; refresh and check its status.`,
            });
        } finally {
            setPendingTask(null);
            startRefresh(() => router.refresh());
        }
    }

    return (
        <Card>
            <CardContent className="p-0">
                <div className="p-4 flex justify-end">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startRefresh(() => router.refresh())}
                        disabled={isRefreshing}
                    >
                        <RefreshCw className={cn("h-4 w-4 mr-2", isRefreshing && "animate-spin")} />
                        Refresh
                    </Button>
                </div>
                {feedback && <p role={feedback.kind === "error" ? "alert" : "status"} className={cn("px-4 pb-3 text-sm", feedback.kind === "error" && "text-destructive")}>{feedback.message}</p>}
                <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-border/60 text-sm">
                        <thead className="bg-muted/40">
                            <tr className="text-muted-foreground">
                                <th className="px-4 py-3 text-left font-semibold">Task</th>
                                <th className="px-4 py-3 text-left font-semibold">Status</th>
                                <th className="px-4 py-3 text-left font-semibold">Created</th>
                                <th className="px-4 py-3 text-left font-semibold">Updated</th>
                                <th className="px-4 py-3 text-left font-semibold">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40">
                            {tasks.length === 0 && (
                                <tr>
                                    <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                                        No AI background tasks yet. Generate a quiz or question set to see it here.
                                    </td>
                                </tr>
                            )}
                            {tasks.map((task) => (
                                <tr key={task.id} className="hover:bg-muted/30">
                                    <td className="px-4 py-3">
                                        <div className="flex flex-col gap-1">
                                            <span className="font-medium text-foreground">{task.label}</span>
                                            <span className="text-xs text-muted-foreground">{formatTaskType(task.type)}</span>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3">
                                        <Badge variant={statusVariant(task.status)}>{task.status.replace(/_/g, " ")}</Badge>
                                        {task.errorMessage && (
                                            <div className="mt-1 text-xs text-destructive">{task.errorMessage}</div>
                                        )}
                                    </td>
                                    <td className="px-4 py-3">
                                        <div className="flex flex-col">
                                            <span>{new Date(task.createdAt).toLocaleDateString()}</span>
                                            <span className="text-xs text-muted-foreground">{new Date(task.createdAt).toLocaleTimeString()}</span>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3">
                                        <span>Updated {new Date(task.updatedAt).toLocaleTimeString()}</span>
                                    </td>
                                    <td className="px-4 py-3">
                                        <div className="flex flex-wrap gap-2">
                                            <Button size="sm" variant="outline" asChild>
                                                <Link href={`/admin/ai-tasks/${task.id}`}>Details</Link>
                                            </Button>
                                            {isRetryableBackgroundTask(task) && (
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => void runTaskAction(task, "retry")}
                                                    disabled={pendingTask !== null || isRefreshing}
                                                >
                                                    {pendingTask === task.id ? "Retrying…" : "Retry"}
                                                </Button>
                                            )}
                                            {isCancellableBackgroundTask(task) && (
                                                <Button
                                                    size="sm"
                                                    variant="destructive"
                                                    onClick={() => void runTaskAction(task, "cancel")}
                                                    disabled={pendingTask !== null || isRefreshing}
                                                >
                                                    {pendingTask === task.id ? "Cancelling…" : "Cancel task"}
                                                </Button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </CardContent>
        </Card>
    );
}
