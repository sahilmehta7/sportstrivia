/** @jest-environment node */
import { renderToStaticMarkup } from "react-dom/server";
import AutopilotPage from "@/app/admin/autopilot/page";
import { prisma } from "@/lib/db";
import { signedReel } from "@/lib/autopilot/publishing";
import { hashContent } from "@/lib/autopilot/batches";

jest.mock("@/lib/db", () => ({ prisma: {
  quiz: { findUnique: jest.fn() }, autopilotBatch: { findMany: jest.fn() },
} }));
jest.mock("@/lib/auth-helpers", () => ({ requireAdmin: jest.fn() }));
jest.mock("@/lib/autopilot/batches", () => ({
  ...jest.requireActual("@/lib/autopilot/batches"), isAutopilotPaused: async () => false,
}));
jest.mock("@/lib/autopilot/publishing", () => ({
  instagramDestination: () => ({ key: "fixture", handle: "fixture" }),
  signedReel: jest.fn().mockResolvedValue("https://example.test/reel"),
}));
jest.mock("@/app/admin/autopilot/actions", () => ({
  setAutopilotPaused: jest.fn(), approveAutopilotBatch: jest.fn(), regenerateAutopilotPreview: jest.fn(),
}));

test("review hides outdated evidence, video and approval after an answer changes", async () => {
  const quiz = { id: "quiz", title: "Cup", questionPool: [{ question: {
    id: "q", questionText: "Winner?", answers: [{ id: "a", answerText: "United", isCorrect: true }],
  } }] };
  (prisma.autopilotBatch.findMany as jest.Mock).mockResolvedValue([{
    id: "batch", quizId: quiz.id, status: "REVIEW", previewKey: "video", contentHash: hashContent(quiz),
    factCheck: { status: "checked", checks: [{ questionId: "q", verdict: "supported", note: "Match report" }] },
  }]);
  (prisma.quiz.findUnique as jest.Mock).mockResolvedValue(quiz);
  const current = renderToStaticMarkup(await AutopilotPage());
  expect(current).toContain("Match report");
  expect(current).toContain("Approve website publication");
  quiz.questionPool[0].question.answers[0].answerText = "City";
  const stale = renderToStaticMarkup(await AutopilotPage());
  expect(stale).toContain("City");
  expect(stale).toContain("Regenerate the preview");
  expect(stale).not.toContain("Match report");
  expect(stale).not.toContain("Approve website publication");
  expect(stale).not.toContain("<video");
  expect(signedReel).toHaveBeenCalledTimes(1);
});
