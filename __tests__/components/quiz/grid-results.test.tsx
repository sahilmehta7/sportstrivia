import { render, screen } from "@testing-library/react";
import { GridResultsPage } from "@/components/grid/GridResultsPage";

it("does not invent rarity statistics or promise a new attempt when rarity and eligibility are unknown", () => {
  render(<GridResultsPage
    quizTitle="Football grid"
    quizSlug="football-grid"
    attemptId="completed"
    score={1}
    totalQuestions={9}
    gridConfig={{ rows: ["Row A", "Row B", "Row C"], cols: ["Column A", "Column B", "Column C"] }}
    answers={[{ questionId: "q1", questionText: "A player", isCorrect: true, textAnswer: "Example", basePoints: 100, totalPoints: 100 }]}
    user={{ name: "Fan" }}
  />);
  expect(screen.getByText("Rarity unavailable")).toBeInTheDocument();
  expect(screen.queryByText("0%")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Play Again" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Quiz details" })).toHaveAttribute("href", "/quizzes/football-grid");
});
