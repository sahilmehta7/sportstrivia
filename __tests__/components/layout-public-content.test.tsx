import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import Link from "next/link";
import { LayoutWrapper } from "@/components/LayoutWrapper";

let currentPath = "/quizzes";
let standalone = false;
let narrowViewport = false;

jest.mock("next/navigation", () => ({
  usePathname: () => currentPath,
  useRouter: () => ({ replace: jest.fn() }),
}));
jest.mock("@/components/shared/MainNavigation", () => ({
  MainNavigation: () => <nav><Link href="/topics">Sports topics</Link></nav>,
}));
jest.mock("@/components/shared/Footer", () => ({ Footer: () => <footer>Sports Trivia</footer> }));
jest.mock("@/components/shared/MobileBottomNav", () => ({ MobileBottomNav: () => <nav aria-label="Mobile navigation" /> }));
jest.mock("@/components/features/onboarding/OnboardingExperience", () => ({ OnboardingExperience: () => null }));
jest.mock("@/components/features/onboarding/AuthInterestOnboardingGate", () => ({ AuthInterestOnboardingGate: () => null }));
jest.mock("@/components/features/onboarding/PreOnboardingFlow", () => ({
  PreOnboardingFlow: () => <aside aria-label="App introduction">App onboarding</aside>,
}));
jest.mock("@/lib/analytics", () => ({ trackEvent: jest.fn() }));

const content = <><h1>Football quizzes</h1><p>Test your football knowledge.</p><Link href="/quizzes/lionel-messi-quiz">Lionel Messi quiz</Link></>;

beforeEach(() => {
  currentPath = "/quizzes";
  standalone = false;
  narrowViewport = false;
  window.localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({ media: query, matches: query.includes("display-mode") ? standalone : narrowViewport,
      addEventListener: jest.fn(), removeEventListener: jest.fn() }),
  });
});

describe("public layout crawlability", () => {
  it.each(["/", "/quizzes", "/topics", "/quizzes/lionel-messi-quiz", "/grids", "/leaderboard"])("includes page content and crawlable navigation in initial HTML for %s", (path) => {
    currentPath = path;
    const html = renderToString(<LayoutWrapper>{content}</LayoutWrapper>);
    expect(html).toContain("<h1>Football quizzes</h1>");
    expect(html).toContain('href="/quizzes/lionel-messi-quiz"');
    expect(html).toContain('href="/topics"');
  });

  it("leaves a fresh mobile browser's quiz directory accessible without app onboarding", () => {
    narrowViewport = true;
    render(<LayoutWrapper>{content}</LayoutWrapper>);
    expect(screen.getByRole("heading", { name: "Football quizzes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lionel Messi quiz" }).closest("[inert]")).toBeNull();
    expect(screen.queryByRole("complementary", { name: "App introduction" })).not.toBeInTheDocument();
  });

  it("keeps installed-app onboarding available without unmounting page content", () => {
    standalone = true;
    narrowViewport = true;
    render(<LayoutWrapper>{content}</LayoutWrapper>);
    expect(screen.getByRole("heading", { name: "Football quizzes" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "App introduction" })).toBeInTheDocument();
    // Underlying HTML stays mounted, but installed-app visitors cannot tab into it.
    expect(screen.getByText("Football quizzes").closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("complementary", { name: "App introduction" }).closest("[inert]")).toBeNull();
  });

  it("does not launch app onboarding for returning visitors who skipped it", () => {
    standalone = true;
    window.localStorage.setItem("hasSkippedPreOnboarding_v1", "true");
    render(<LayoutWrapper>{content}</LayoutWrapper>);
    expect(screen.getByRole("heading", { name: "Football quizzes" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "App introduction" })).not.toBeInTheDocument();
  });

  it("preserves the admin bypass and the distraction-free quiz play layout", () => {
    currentPath = "/admin";
    expect(renderToString(<LayoutWrapper>{content}</LayoutWrapper>)).not.toContain('href="/topics"');
    currentPath = "/quizzes/lionel-messi-quiz/play";
    const html = renderToString(<LayoutWrapper>{content}</LayoutWrapper>);
    expect(html).toContain("<h1>Football quizzes</h1>");
    expect(html).not.toContain('aria-label="Mobile navigation"');
  });
});
