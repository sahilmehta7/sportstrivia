import { render, screen } from "@testing-library/react";
import { QuizzesContent } from "@/app/quizzes/QuizzesContent";
import { parsePublicFilters } from "@/app/quizzes/quiz-utils";
import { QuizListSection } from "@/app/quizzes/components/quiz-list-section";
import { getPublicQuizList, type PublicQuizListItem } from "@/lib/services/public-quiz.service";
import { buildPublicQuizWhereClause, buildQuizWhereClause } from "@/lib/dto/quiz-filters.dto";

jest.mock("@/lib/auth", () => ({ auth: jest.fn(async () => null) }));
jest.mock("@/lib/services/public-quiz.service", () => ({ getPublicQuizList: jest.fn() }));
jest.mock("@/components/quiz/ShowcaseQuizCard", () => ({
  ShowcaseQuizCard: ({ title, href }: { title: string; href: string }) => <a href={href}>{title}</a>,
}));
jest.mock("@/app/quizzes/quiz-utils", () => {
  const actual = jest.requireActual("@/app/quizzes/quiz-utils");
  return actual;
});
jest.mock("@/lib/db", () => ({ prisma: {} }));
jest.mock("@/lib/services/daily-game.service", () => ({ getTodaysGame: jest.fn() }));
jest.mock("@/lib/services/interest-profile.service", () => ({ getInterestProfileForUser: jest.fn() }));

function quiz(sport: string, id: string): PublicQuizListItem {
  return { id, slug: id, title: id, sport, duration: 300, difficulty: "MEDIUM", _count: { attempts: 0, questionPool: 10 } } as PublicQuizListItem;
}

describe("sport catalog discovery", () => {
  it("combines association football aliases without hiding small or unrelated sports", () => {
    render(<QuizzesContent quizzes={[
      quiz("Football", "premier-league"), quiz("Soccer", "world-cup"),
      quiz("Football (Soccer)", "champions-league"), quiz("American Football", "nfl"),
      quiz("Badminton", "badminton-finals"),
    ]} />);
    expect(screen.getAllByRole("heading", { name: "Football" })).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "Soccer" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "American Football" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Badminton" })).toBeInTheDocument();
    for (const name of ["premier-league", "world-cup", "champions-league", "nfl", "badminton-finals"]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", "/quizzes/" + name);
    }
  });

  it("queries all football aliases exactly (case-insensitive) while leaving admin filters unchanged", () => {
    for (const alias of ["Football", "Soccer", "Football (Soccer)"]) {
      expect(buildPublicQuizWhereClause({ sport: alias }).sport).toEqual({
        in: ["Football", "Soccer", "Football (Soccer)"], mode: "insensitive",
      });
    }
    expect(buildPublicQuizWhereClause({ sport: "American Football" }).sport).toEqual({
      in: ["American Football"], mode: "insensitive",
    });
    expect(buildQuizWhereClause({ sport: "Soccer" }).sport).toBe("Soccer");
    expect(buildPublicQuizWhereClause({ sport: "Kabaddi" }).sport).toEqual({ in: ["Kabaddi"], mode: "insensitive" });
  });

  it("rejects non-finite filters and bounds Prisma integer pagination and duration values", () => {
    const filters = parsePublicFilters({ page: "9".repeat(400), minDuration: "0.001", maxDuration: "Infinity", minRating: "Infinity" });
    expect(filters.page).toBe(1);
    expect(filters.minDuration).toBe(1);
    expect(filters.maxDuration).toBeUndefined();
    expect(filters.minRating).toBeUndefined();
    expect(parsePublicFilters({ page: "999999999999", minDuration: "999999999999" }).page).toBeLessThanOrEqual(100000);
    expect(parsePublicFilters({ minDuration: "999999999999" }).minDuration).toBeLessThanOrEqual(2147483647);
  });

  it("honors sport, search and page and exposes matching pagination links", async () => {
    jest.mocked(getPublicQuizList).mockResolvedValue({
      quizzes: [quiz("Soccer", "world-cup")],
      pagination: { page: 2, limit: 12, total: 36, pages: 3 },
      filters: { sport: "Football" },
    });
    render(await QuizListSection({ searchParams: { sport: "Football", search: "world cup", page: "2" } }));
    expect(getPublicQuizList).toHaveBeenCalledTimes(1);
    expect(getPublicQuizList).toHaveBeenCalledWith(expect.objectContaining({
      sport: "Football", search: "world cup", page: 2, limit: 12,
    }), expect.anything());
    expect(screen.getByRole("link", { name: "world-cup" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/quizzes?sport=Football&search=world+cup&page=3");
    const jsonLd = document.querySelector('script[type="application/ld+json"]')?.textContent;
    expect(jsonLd).toContain("world-cup");
  });
});
