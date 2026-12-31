import { NextRequest } from "next/server";
import { withQuestionPoolWrite } from "@/lib/services/question-pool-writes.service";
import { syncTopicsFromQuestionPool } from "@/lib/services/quiz-topic-sync.service";
import { requireAdmin } from "@/lib/auth-helpers";
import { handleError, successResponse } from "@/lib/errors";

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        await requireAdmin();
        const { id } = await params;

        const counts = await withQuestionPoolWrite(id, async tx => {
            await syncTopicsFromQuestionPool(id, tx);
            return {
                totalQuestions: await tx.quizQuestionPool.count({ where: { quizId: id } }),
                configCount: await tx.quizTopicConfig.count({ where: { quizId: id } }),
            };
        }, { membershipChanged: false });

        return successResponse({ message: "Topic configurations recomputed successfully", ...counts });
    } catch (error) {
        return handleError(error);
    }
}
