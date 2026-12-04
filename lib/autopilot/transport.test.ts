/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import proxy from "@/proxy";
import { sanitizeQuestionForVideo } from "@/video/load-quiz-for-video";

jest.mock("@/lib/auth-edge", () => ({
  auth: (handler: unknown) => handler,
}));

const runProxy = proxy as unknown as (request: NextRequest) => Promise<Response>;

test("server-to-server MCP requests reach the OAuth handler", async () => {
  const request = new NextRequest("https://staging.example.com/api/mcp", { method: "POST" });
  expect((await runProxy(request)).headers.get("x-middleware-next")).toBe("1");
});

test("browser origin checks still apply to admin API mutations", async () => {
  const request = new NextRequest("https://staging.example.com/api/admin/quizzes/import", { method: "POST" });
  expect((await runProxy(request)).status).toBe(403);
});

test("a legacy reel with a fifth correct option retains the correct answer", () => {
  const clip = sanitizeQuestionForVideo({
    order: 0,
    question: {
      id: "question",
      questionText: "Which player won?",
      timeLimit: null,
      answers: ["A", "B", "C", "D", "E"].map(answerText => ({ id: answerText, answerText, isCorrect: answerText === "E" })),
    },
    quizSlug: "test-quiz",
  });
  expect(clip.options).toHaveLength(4);
  expect(clip.options[clip.correctAnswerIndex]).toBe("E");
});
