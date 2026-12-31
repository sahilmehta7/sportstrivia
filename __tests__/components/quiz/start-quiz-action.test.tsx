import { render, screen } from "@testing-library/react";
import { StartQuizButton } from "@/app/quizzes/[slug]/start-quiz-button";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));

const quiz = { slug: "cup-finals", isPublished: true, status: "PUBLISHED" as const, startTime: null, endTime: null };
const now = new Date("2026-12-30T12:00:00Z");

it("offers sign-in to guests rather than promising immediate play", () => {
  render(<StartQuizButton quiz={quiz} isSignedIn={false} now={now} attemptLimit={null} bestAttemptId={null} />);
  expect(screen.getByRole("link", { name: "Sign in to play" })).toHaveAttribute(
    "href", "/auth/signin?callbackUrl=%2Fquizzes%2Fcup-finals%2Fplay"
  );
  expect(screen.queryByRole("link", { name: "Play quiz" })).not.toBeInTheDocument();
});

it("opens only at the scheduled start time and stays playable through the inclusive end time", () => {
  const scheduled = { ...quiz, startTime: new Date(now.getTime() + 1000) };
  const { rerender } = render(<StartQuizButton quiz={scheduled} isSignedIn now={now} attemptLimit={null} bestAttemptId={null} />);
  expect(screen.getByText(/^Opens /)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Play quiz" })).not.toBeInTheDocument();
  rerender(<StartQuizButton quiz={{ ...scheduled, startTime: now, endTime: now }} isSignedIn now={now} attemptLimit={null} bestAttemptId={null} />);
  expect(screen.getByRole("link", { name: "Play quiz" })).toHaveAttribute("href", "/quizzes/cup-finals/play");
  rerender(<StartQuizButton quiz={{ ...quiz, endTime: new Date(now.getTime() - 1000) }} isSignedIn now={now} attemptLimit={null} bestAttemptId={null} />);
  expect(screen.getByText("This quiz has ended.")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Play quiz" })).not.toBeInTheDocument();
});

it("offers a completed result when the attempt limit is reached, not a resume or replay", () => {
  const limit = { max: 1, used: 1, remainingBeforeStart: 0, period: "DAILY" as const, windowStart: new Date("2026-12-30T00:00:00Z"), resetAt: new Date("2026-12-31T00:00:00Z"), referenceDate: now, isLimitReached: true };
  render(<StartQuizButton quiz={quiz} isSignedIn now={now} attemptLimit={limit} bestAttemptId="completed-attempt" />);
  expect(screen.getByRole("link", { name: "View best result" })).toHaveAttribute("href", "/quizzes/cup-finals/results/completed-attempt");
  expect(screen.getByText(/Attempts reset 31 Dec 2026/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /play|resume/i })).not.toBeInTheDocument();
});

it("does not let an administrator start an unpublished preview", () => {
  render(<StartQuizButton quiz={{ ...quiz, isPublished: false }} isSignedIn now={now} attemptLimit={null} bestAttemptId={null} />);
  expect(screen.getByText("This quiz is not published.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Browse quizzes" })).toHaveAttribute("href", "/quizzes");
});
