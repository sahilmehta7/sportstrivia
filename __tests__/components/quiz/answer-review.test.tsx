import { render, screen } from "@testing-library/react";
import { AnswerReview } from "@/components/quiz/results/AnswerReview";

const skippedAnswer = {
  id: "answer-1",
  isCorrect: false,
  wasSkipped: true,
  totalPoints: 0,
  answer: null,
  textAnswer: null,
  question: {
    questionText: "Where was the final played?",
    questionImageUrl: null,
    explanation: "The final took place in London.",
    explanationImageUrl: null,
    explanationVideoUrl: null,
    answers: [{ answerText: "London", answerImageUrl: null }],
  }
};

it("shows the correct answer and explanation for a skipped question once answers are revealed", () => {
  render(<AnswerReview answers={[skippedAnswer]} revealAnswers />);
  expect(screen.getByText("London")).toBeInTheDocument();
  expect(screen.getByText("The final took place in London.")).toBeInTheDocument();
});

it("withholds correct answers and explanations until the reveal time", () => {
  render(<AnswerReview answers={[skippedAnswer]} revealAnswers={false} />);
  expect(screen.getByText("Correct answers and explanations are not available yet.")).toBeInTheDocument();
  expect(screen.queryByText("London")).not.toBeInTheDocument();
  expect(screen.queryByText("The final took place in London.")).not.toBeInTheDocument();
});

it("labels a zero-point answer explicitly rather than hiding the score", () => {
  render(<AnswerReview answers={[skippedAnswer]} revealAnswers />);
  expect(screen.getByText("0 points")).toBeInTheDocument();
});
