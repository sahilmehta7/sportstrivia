import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QuizPlayClient } from "@/components/quiz/QuizPlayClient";
import { trackEvent } from "@/lib/analytics";

Object.assign(performance, { mark: jest.fn(), measure: jest.fn() });
const mockRouter = { push: jest.fn() };
const mockToast = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => mockRouter }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock("@/lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("@/lib/config/quiz-ui", () => ({ ENABLE_NEW_QUIZ_UI: false }));
jest.mock("@/components/quiz/QuizPlayUI", () => ({ QuizPlayUI: () => null }));

const reply = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status });
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });
async function play() {
  const request = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply({
    attempt: { id: "run" }, quiz: {}, questions: [{ id: "q", questionText: "Who won?",
      answers: [{ id: "a", answerText: "Arsenal" }] }],
  }));
  render(<QuizPlayClient quizId="cup" quizSlug="cup" quizTitle="Cup" />);
  const answer = await screen.findByText("Arsenal");
  return { request, answer };
}

test("a failed save with an incomplete attempt retries the identical answer batch", async () => {
  const { request, answer } = await play();
  request.mockResolvedValueOnce(reply(null, 500))
    .mockResolvedValueOnce(reply({ attempt: { id: "run", completedAt: null } }))
    .mockResolvedValueOnce(reply({ attempt: { id: "run" } }));
  fireEvent.click(answer);
  const retry = await screen.findByRole("button", { name: "Retry submission" });
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(trackEvent).not.toHaveBeenCalledWith("quiz_complete", expect.anything());
  fireEvent.click(retry);
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/quizzes/cup/results/run?fresh=1"));
  expect(request.mock.calls[3][0]).toBe("/api/attempts/run");
  expect(request.mock.calls[3][1]?.body).toEqual(request.mock.calls[1][1]?.body);
  expect(request.mock.calls[3][1]?.method).toBe("PATCH");
  expect(jest.mocked(trackEvent).mock.calls.filter(([name]) => name === "quiz_complete")).toHaveLength(1);
});

test("a lost response recovers a confirmed completion without resubmitting", async () => {
  const { request, answer } = await play();
  request.mockRejectedValueOnce(new Error("connection lost"))
    .mockResolvedValueOnce(reply({ attempt: { id: "run", completedAt: new Date().toISOString() } }));
  fireEvent.click(answer);
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/quizzes/cup/results/run?fresh=1"));
  expect(request).toHaveBeenCalledTimes(3);
});
