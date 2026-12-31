import { draftKey, readDraft, saveDraft } from "@/lib/quiz-draft";
import { StrictMode } from "react";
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
afterEach(() => { sessionStorage.clear(); jest.restoreAllMocks(); jest.clearAllMocks(); });
async function play() {
  const request = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply({
    attempt: { id: "run" }, quiz: {}, questions: [{ id: "q", questionText: "Who won?",
      answers: [{ id: "a", answerText: "Arsenal" }] }],
  }));
  render(<QuizPlayClient userId="fan" quizId="cup" quizSlug="cup" quizTitle="Cup" />);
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

const key = draftKey("fan", "cup");
const game = { attempt: { id: "run" }, quiz: {}, questions: [
  { id: "q", questionText: "Who won?", answers: [{ id: "a", answerText: "Arsenal" }] },
  { id: "q2", questionText: "Who lost?", answers: [{ id: "b", answerText: "Chelsea" }] },
] };
const client = <StrictMode><QuizPlayClient userId="fan" quizId="cup" quizSlug="cup" quizTitle="Cup" /></StrictMode>;

test("refresh restores the next question once and submits both answers", async () => {
  const request = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(game))
    .mockResolvedValueOnce(reply(game)).mockResolvedValueOnce(reply({ attempt: game.attempt }));
  const first = render(client);
  fireEvent.click(await screen.findByText("Arsenal"));
  first.unmount();
  expect(sessionStorage.getItem(key)).not.toContain("Arsenal");
  expect(readDraft(draftKey("other", "cup"))).toBeNull();
  render(client);
  fireEvent.click(await screen.findByText("Chelsea"));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({ quizId: "cup", resumeAttemptId: "run" });
  expect(JSON.parse(String(request.mock.calls[2][1]?.body)).answers.map((a: {answerId:string}) => a.answerId)).toEqual(["a", "b"]);
  expect(readDraft(key)).toBeNull();
  expect(trackEvent).toHaveBeenCalledTimes(2);
});

test("refresh after the last answer retries the saved batch", async () => {
  const answers = [{ questionId: "q", answerId: "a", timeSpent: 5 }];
  saveDraft(key, { id: "run", expires: Date.now() + 5000, deadline: Date.now(), answers });
  const request = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply({ ...game, questions: game.questions.slice(0, 1) }))
    .mockResolvedValueOnce(reply({ attempt: game.attempt }));
  render(client);
  fireEvent.click(await screen.findByRole("button", { name: "Retry submission" }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({ answers });
});

test("expired and malformed drafts are discarded", () => {
  saveDraft(key, { id: "run", expires: Date.now() - 1, deadline: Date.now(), answers: [] });
  expect(readDraft(key)).toBeNull();
  sessionStorage.setItem(key, "{");
  expect(readDraft(key)).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
});
