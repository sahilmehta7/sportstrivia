import React from "react";
import { render, screen } from "@testing-library/react";
import { AuthenticatedPersonalizedHome } from "@/components/home/AuthenticatedPersonalizedHome";
import type { PersonalizedHomePayload } from "@/types/personalized-home";

function makePayload(overrides?: Partial<PersonalizedHomePayload>): PersonalizedHomePayload {
  return {
    generatedAt: "2026-04-03T00:00:00.000Z",
    userSummary: {
      userId: "user_1",
      displayName: "Sahil",
      currentStreak: 4,
      longestStreak: 11,
    },
    continuePlaying: [
      {
        id: "attempt_1",
        title: "IPL Captains Through The Years",
        slug: "ipl-captains-through-the-years",
        coverImageUrl: null,
        lastPlayedLabel: "Played yesterday",
        streak: 4,
        daysOfWeek: [true, true, false, true, false, false, true],
      },
    ],
    dailyChallenge: {
      gameId: "daily_1",
      gameType: "WORD",
      displayName: "Cricket Clutch Word",
      gameNumber: 123,
      isCompleted: false,
      maxGuesses: 6,
    },
    sports: [],
    rails: [],
    starterCollections: [
      {
        id: "collection_1",
        slug: "new-to-cricket",
        name: "New to Cricket",
        description: "Start with foundational cricket packs.",
        coverImageUrl: null,
      },
    ],
    ...overrides,
  };
}

describe("AuthenticatedPersonalizedHome", () => {
  it("links directly to sport hubs even when no daily puzzle or recommendations are available", () => {
    const payload = makePayload({
      sports: [{ name: "Cricket", slug: "cricket" }, { name: "Football", slug: "soccer" }],
      dailyChallenge: null,
      continuePlaying: [],
      starterCollections: [],
    });

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByRole("link", { name: "Cricket" })).toHaveAttribute("href", "/topics/cricket");
    expect(screen.getByRole("link", { name: "Football" })).toHaveAttribute("href", "/topics/soccer");
    expect(screen.getByText(/No puzzle is available today/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /All sports/i })).toHaveAttribute("href", "/topics");
  });

  it("continues today's daily puzzle when the user has guesses remaining", () => {
    const payload = makePayload();
    payload.dailyChallenge = { ...payload.dailyChallenge!, solved: false, guessCount: 2 };

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByText("2 of 6 guesses used")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue puzzle/i })).toHaveAttribute("href", "/daily");
    expect(screen.queryByRole("link", { name: /Play now/i })).not.toBeInTheDocument();
  });

  it.each([
    [true, 3, "Solved in 3 of 6 guesses"],
    [false, 6, "Completed · Not solved"],
  ] as const)("shows the persisted result for a completed daily puzzle (%s)", (solved, guessCount, status) => {
    const payload = makePayload();
    payload.dailyChallenge = { ...payload.dailyChallenge!, solved, guessCount, isCompleted: true };

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByText(status)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View result" })).toHaveAttribute("href", "/daily");
    expect(screen.queryByRole("link", { name: /Play now|Continue puzzle/i })).not.toBeInTheDocument();
  });

  it("shows daily challenge first and describes completed history without implying an active run", () => {
    render(<AuthenticatedPersonalizedHome payload={makePayload()} variant="treatment" />);
    const history = screen.getByRole("heading", { name: "Recently played" });
    const daily = screen.getByRole("heading", { name: "Cricket Clutch Word" });
    expect(daily.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("In Progress")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Resume|Play again/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Played played yesterday/i)).not.toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: /View quiz IPL Captains/ })) {
      expect(link).toHaveAttribute("href", "/quizzes/ipl-captains-through-the-years");
    }
  });

  it("opens the real completed result independently of visiting the quiz again", () => {
    render(<AuthenticatedPersonalizedHome payload={makePayload()} variant="treatment" />);

    expect(screen.getByRole("link", { name: /View result IPL Captains/ })).toHaveAttribute(
      "href", "/quizzes/ipl-captains-through-the-years/results/attempt_1"
    );
    expect(screen.getByRole("link", { name: /View quiz IPL Captains/ })).toHaveAttribute(
      "href", "/quizzes/ipl-captains-through-the-years"
    );
  });

  it("does not promise another attempt when the quiz was completed today", () => {
    const payload = makePayload();
    payload.continuePlaying[0].lastPlayedLabel = "Today";
    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);
    expect(screen.getAllByRole("link", { name: /View quiz IPL Captains/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Resume|Play again IPL/ })).not.toBeInTheDocument();
  });

  it("labels the all-time popularity fallback without claiming a current trend", () => {
    const payload = makePayload({
      rails: [
        {
          kind: "TRENDING_IN_YOUR_SPORTS",
          title: "Trending in Your Sports",
          trendScope: "PLATFORM",
          items: [
            {
              quizId: "quiz_1",
              slug: "global-hot-streaks",
              title: "Global Hot Streaks",
              coverImageUrl: null,
              difficulty: "MEDIUM",
              estimatedDuration: 6,
              reasonLabel: "Because you follow IPL",
              sourceKind: "TRENDING_PLATFORM",
            },
          ],
        },
      ],
    });

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByRole("heading", { name: /Popular quizzes/i })).toBeInTheDocument();
    expect(screen.getAllByText("Popular quizzes").length).toBeGreaterThanOrEqual(1);
  });

  it("renders sport-scoped trending rail title and item content", () => {
    const payload = makePayload({
      rails: [
        {
          kind: "TRENDING_IN_YOUR_SPORTS",
          title: "Trending in Your Sports",
          trendScope: "SPORT_SCOPED",
          items: [
            {
              quizId: "quiz_2",
              slug: "ipl-powerplay-masters",
              title: "IPL Powerplay Masters",
              coverImageUrl: null,
              difficulty: "HARD",
              estimatedDuration: 8,
              reasonLabel: "Trending in cricket",
              sourceKind: "TRENDING_SPORT",
            },
          ],
        },
      ],
    });

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByRole("heading", { name: /Popular in your sports/i })).toBeInTheDocument();
    expect(screen.getAllByText(/IPL Powerplay Masters/i).length).toBeGreaterThanOrEqual(1);
  });

  it("renders the core personalized modules and cta surfaces", () => {
    const payload = makePayload({
      rails: [
        {
          kind: "BECAUSE_YOU_LIKE",
          title: "Because You Like Cricket",
          items: [
            {
              quizId: "quiz_3",
              slug: "swing-kings",
              title: "Swing Kings",
              coverImageUrl: null,
              difficulty: "EASY",
              estimatedDuration: 5,
              reasonLabel: "Because you like pace bowling",
              sourceKind: "INTEREST_PROFILE",
            },
          ],
        },
      ],
    });

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByRole("heading", { name: /Welcome back, Sahil/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Recently played/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Cricket Clutch Word/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Starter Collections/i })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Swing Kings/i }).length).toBeGreaterThanOrEqual(1);
  });

  it("renders newly added personalized rail kinds", () => {
    const payload = makePayload({
      rails: [
        {
          kind: "RELATED_TO_YOUR_FOLLOWS",
          title: "Related to Your Follows",
          items: [
            {
              quizId: "quiz_10",
              slug: "related-quiz",
              title: "Related Quiz",
              coverImageUrl: null,
              difficulty: "MEDIUM",
              estimatedDuration: 7,
              reasonLabel: "Related to your follows: Mumbai Indians",
              sourceKind: "RELATED_FOLLOWS",
            },
          ],
        },
      ],
      starterCollections: [],
    });

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByRole("heading", { name: /Related to Your Follows/i })).toBeInTheDocument();
    expect(screen.getByText("Related to your follows: Mumbai Indians")).toBeInTheDocument();
  });

  it("renders duplicate top-sport rail kinds as separate sections", () => {
    const payload = makePayload({
      rails: [
        {
          kind: "MORE_FROM_YOUR_TOP_SPORTS",
          railId: "MORE_FROM_YOUR_TOP_SPORTS:cricket",
          title: "More From Cricket",
          items: [
            {
              quizId: "quiz_cricket_1",
              slug: "quiz-cricket-1",
              title: "Cricket Quiz",
              coverImageUrl: null,
              difficulty: "MEDIUM",
              estimatedDuration: 6,
              reasonLabel: "More from Cricket",
              sourceKind: "TOP_SPORTS",
            },
          ],
        },
        {
          kind: "MORE_FROM_YOUR_TOP_SPORTS",
          railId: "MORE_FROM_YOUR_TOP_SPORTS:tennis",
          title: "More From Tennis",
          items: [
            {
              quizId: "quiz_tennis_1",
              slug: "quiz-tennis-1",
              title: "Tennis Quiz",
              coverImageUrl: null,
              difficulty: "MEDIUM",
              estimatedDuration: 6,
              reasonLabel: "More from Tennis",
              sourceKind: "TOP_SPORTS",
            },
          ],
        },
      ],
      starterCollections: [],
    });

    render(<AuthenticatedPersonalizedHome payload={payload} variant="treatment" />);

    expect(screen.getByRole("heading", { name: /More From Cricket/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /More From Tennis/i })).toBeInTheDocument();
  });
});
