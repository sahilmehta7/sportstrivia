import { render, screen } from "@testing-library/react";
import SearchPage, { metadata } from "@/app/search/page";
import { getPublicQuizList, getPublicQuizFilterOptions } from "@/lib/services/public-quiz.service";
import { searchTopics } from "@/lib/services/topic.service";

jest.mock("@/lib/services/public-quiz.service", () => ({
  getPublicQuizList: jest.fn(),
  getPublicQuizFilterOptions: jest.fn(),
}));
jest.mock("@/lib/services/topic.service", () => ({ searchTopics: jest.fn() }));

const quizzes = jest.mocked(getPublicQuizList);
const filters = jest.mocked(getPublicQuizFilterOptions);
const topics = jest.mocked(searchTopics);

beforeEach(() => {
  jest.resetAllMocks();
  filters.mockResolvedValue({ sports: ["Cricket", "Football"], difficulties: ["EASY", "MEDIUM", "HARD"], topics: [], tags: [] });
});

it("provides a guest search form on the initial page without running an empty search", async () => {
  render(await SearchPage({ searchParams: Promise.resolve({ search: "   " }) }));
  const form = screen.getByRole("search");
  expect(form).toHaveAttribute("action", "/search");
  expect(form).toHaveAttribute("method", "get");
  expect(screen.getByRole("searchbox", { name: "Search quizzes and topics" })).toHaveAttribute("name", "search");
  expect(screen.getByRole("button", { name: "Search" })).toHaveAttribute("type", "submit");
  expect(screen.getByRole("link", { name: "Browse quizzes" })).toHaveAttribute("href", "/quizzes");
  expect(quizzes).not.toHaveBeenCalled();
  expect(topics).not.toHaveBeenCalled();
  expect(metadata.robots).toEqual(expect.objectContaining({ index: false, follow: true }));
});

const fixtureQuiz: Awaited<ReturnType<typeof getPublicQuizList>>["quizzes"][number] = {
  id: "uuid-quiz", slug: "world-cup-quiz", title: "World Cup challenge",
  description: null, descriptionImageUrl: null, sport: "Soccer", difficulty: "MEDIUM",
  duration: 30, passingScore: 70, averageRating: 0, totalReviews: 0, isFeatured: false,
  startTime: null, endTime: null, createdAt: new Date("2025-01-01"), maxAttemptsPerUser: null,
  attemptResetPeriod: "NEVER", completionBonus: 0, _count: { questionPool: 5, attempts: 12 }, tags: [],
};
const fixtureTopic: Awaited<ReturnType<typeof searchTopics>>["topics"][number] = {
  id: "uuid-topic", slug: "fifa-world-cup", name: "FIFA World Cup", description: null,
  level: 2, parent: { id: "football-id", slug: "football", name: "Football" }, _count: { quizTopicConfigs: 1 },
};
const emptyQuizzes = { quizzes: [], pagination: { page: 1, limit: 12, total: 0, pages: 0 }, filters: {} };
const emptyTopics = { topics: [], pagination: { page: 1, limit: 9, total: 0, pages: 0 } };

it("keeps search and filters populated, sends the existing service filters and links to canonical quiz and topic URLs", async () => {
  quizzes.mockResolvedValue({ ...emptyQuizzes, quizzes: [fixtureQuiz], pagination: { page: 2, limit: 1, total: 4, pages: 4 } });
  topics.mockResolvedValue({ ...emptyTopics, topics: [fixtureTopic], pagination: { page: 1, limit: 9, total: 1, pages: 1 } });
  render(await SearchPage({ searchParams: Promise.resolve({ search: "  World  Cup ", sport: "Soccer", difficulty: "MEDIUM", page: "2", limit: "1" }) }));
  expect(screen.getByRole("searchbox")).toHaveValue("World Cup");
  expect(screen.getByRole("combobox", { name: "Quiz sport" })).toHaveValue("Football");
  expect(screen.getByRole("combobox", { name: "Quiz difficulty" })).toHaveValue("MEDIUM");
  expect(quizzes).toHaveBeenCalledWith({ search: "World Cup", sport: "Football", difficulty: "MEDIUM", page: 2, limit: 1 });
  expect(screen.getByRole("link", { name: /World Cup challenge/ })).toHaveAttribute("href", "/quizzes/world-cup-quiz");
  expect(screen.getByRole("link", { name: "FIFA World Cup" })).toHaveAttribute("href", "/topics/fifa-world-cup");
  expect(screen.getByRole("link", { name: "Clear search" })).toHaveAttribute("href", "/search");
  expect(screen.getByRole("search").querySelector("[name=page]")).not.toBeInTheDocument();
  const next = new URL(screen.getByRole("link", { name: "Next page" }).getAttribute("href")!, "https://fixture.invalid");
  expect(Object.fromEntries(next.searchParams)).toEqual({ search: "World Cup", sport: "Football", difficulty: "MEDIUM", limit: "1", page: "3" });
});

it("distinguishes a genuine zero-result response from a service failure", async () => {
  quizzes.mockResolvedValue(emptyQuizzes);
  topics.mockResolvedValue(emptyTopics);
  render(await SearchPage({ searchParams: Promise.resolve({ search: "no-such-quiz" }) }));
  expect(screen.getByText("No matching quizzes.")).toBeInTheDocument();
  expect(screen.getByText("No matching topics.")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("shows matching topics and a retry when only quiz search fails", async () => {
  quizzes.mockRejectedValue(new Error("fixture quiz failure"));
  topics.mockResolvedValue({ ...emptyTopics, topics: [fixtureTopic] });
  render(await SearchPage({ searchParams: Promise.resolve({ search: "World Cup", sport: "Football" }) }));
  expect(screen.getByRole("alert")).toHaveTextContent("Quiz results could not be loaded.");
  expect(screen.getByRole("link", { name: "FIFA World Cup" })).toHaveAttribute("href", "/topics/fifa-world-cup");
  expect(screen.queryByText("No matching quizzes.")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Retry search" })).toHaveAttribute("href", "/search?search=World+Cup&sport=Football");
});

it("shows matching quizzes when only topic search fails", async () => {
  quizzes.mockResolvedValue({ ...emptyQuizzes, quizzes: [fixtureQuiz] });
  topics.mockRejectedValue(new Error("fixture topic failure"));
  render(await SearchPage({ searchParams: Promise.resolve({ search: "World Cup" }) }));
  expect(screen.getByRole("alert")).toHaveTextContent("Topic results could not be loaded.");
  expect(screen.getByRole("link", { name: /World Cup challenge/ })).toHaveAttribute("href", "/quizzes/world-cup-quiz");
  expect(screen.queryByText("No matching topics.")).not.toBeInTheDocument();
});

it("provides recovery without misreporting no results when both services fail", async () => {
  quizzes.mockRejectedValue(new Error("fixture quiz failure"));
  topics.mockRejectedValue(new Error("fixture topic failure"));
  filters.mockRejectedValue(new Error("fixture filter failure"));
  render(await SearchPage({ searchParams: Promise.resolve({ search: "World Cup" }) }));
  expect(screen.getByRole("alert")).toHaveTextContent("Search is temporarily unavailable");
  expect(screen.queryByText(/No matching/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
  expect(screen.getByRole("link", { name: "Retry search" })).toHaveAttribute("href", "/search?search=World+Cup");
});

it("offers a first-page recovery for a stale out-of-range page rather than reporting zero matches", async () => {
  quizzes.mockResolvedValue({ ...emptyQuizzes, pagination: { page: 9, limit: 12, total: 5, pages: 1 } });
  topics.mockResolvedValue(emptyTopics);
  render(await SearchPage({ searchParams: Promise.resolve({ search: "World Cup", page: "9" }) }));
  expect(screen.getByText("No quizzes on this page.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to first page" })).toHaveAttribute("href", "/search?search=World+Cup");
});
