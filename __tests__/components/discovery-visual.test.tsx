import { fireEvent, render, screen, within } from "@testing-library/react";
import { QuizzesPageHeader } from "@/components/quizzes/quizzes-page-header";
import { TopicsContent } from "@/components/topics/TopicsContent";
import { MobileBottomNav } from "@/components/shared/MobileBottomNav";
import { QuizCardRail } from "@/components/quiz/QuizCardRail";
import { HeroSection } from "@/components/home/HeroSection";
import { usePathname } from "next/navigation";

jest.mock("next/navigation", () => ({ usePathname: jest.fn() }));
const mockPathname = jest.mocked(usePathname);

const cricket = { id: "1", title: "Cricket", description: "Test cricket and T20", href: "/topics/cricket", quizCount: 1 };
const football = { id: "2", title: "Association Football", description: "World Cup and leagues", href: "/topics/football", quizCount: 12 };
const badminton = { id: "3", title: "Badminton", description: null, href: "/topics/badminton", quizCount: 0 };

describe("public discovery presentation", () => {
  it("uses a plain catalogue heading without unsupported verification claims", () => {
    render(<QuizzesPageHeader />);
    expect(screen.getByRole("heading", { name: "Sports trivia quizzes", level: 1 })).toBeInTheDocument();
    expect(screen.queryByText("Verified Content")).not.toBeInTheDocument();
  });

  it("keeps every sport discoverable without duplicate featured links and supports recovery from an empty search", () => {
    render(<TopicsContent featured={[football]} topics={[cricket, football, badminton]} />);
    expect(screen.getAllByRole("link", { name: /Association Football/ })).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Badminton/ })).toHaveAttribute("href", "/topics/badminton");
    expect(within(screen.getByRole("link", { name: /Cricket/ })).getByText("1 quiz")).toBeInTheDocument();
    const search = screen.getByRole("searchbox", { name: "Search sports topics" });
    fireEvent.change(search, { target: { value: "  world cup  " } });
    expect(screen.getByRole("link", { name: /Association Football/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Badminton/ })).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "no match" } });
    expect(screen.getByText(/No sports match/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(search).toHaveValue("");
    expect(screen.getByRole("link", { name: /Badminton/ })).toBeInTheDocument();
  });

  it("marks the real mobile nav section and rejects prefix lookalikes", () => {
    mockPathname.mockReturnValue("/quizzes/premier-league");
    const { rerender } = render(<MobileBottomNav />);
    const nav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(nav).getByRole("link", { name: "Play" })).toHaveAttribute("aria-current", "location");
    mockPathname.mockReturnValue("/quizzes");
    rerender(<MobileBottomNav />);
    expect(within(nav).getByRole("link", { name: "Play" })).toHaveAttribute("aria-current", "page");
    mockPathname.mockReturnValue("/quizzes-extra");
    rerender(<MobileBottomNav />);
    expect(nav.querySelector("[aria-current]")).toBeNull();
  });

  it("exposes rail controls only when overflow exists and disables the relevant endpoint", () => {
    render(<QuizCardRail label="Football quizzes"><span>First quiz</span><span>Second quiz</span></QuizCardRail>);
    const rail = screen.getByRole("region", { name: "Football quizzes" });
    expect(screen.queryByRole("button", { name: "Scroll Football quizzes right" })).not.toBeInTheDocument();
    Object.defineProperties(rail, {
      clientWidth: { value: 320, configurable: true },
      scrollWidth: { value: 640, configurable: true },
      scrollLeft: { value: 0, writable: true, configurable: true },
    });
    rail.scrollBy = jest.fn();
    fireEvent.scroll(rail);
    expect(screen.getByRole("button", { name: "Scroll Football quizzes left" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Scroll Football quizzes right" }));
    expect(rail.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 280 }));
    rail.scrollLeft = 320;
    fireEvent.scroll(rail);
    expect(screen.getByRole("button", { name: "Scroll Football quizzes right" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Scroll Football quizzes left" })).toBeEnabled();
  });

  it("lets a guest browse quizzes before asking them to sign in", () => {
    render(<HeroSection />);
    expect(screen.getByRole("link", { name: "Explore quizzes" })).toHaveAttribute("href", "/quizzes");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth/signin");
    expect(screen.queryByText("Professional Edition")).not.toBeInTheDocument();
  });
});
