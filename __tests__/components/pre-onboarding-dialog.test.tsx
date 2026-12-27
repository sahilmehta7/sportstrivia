import { render, screen } from "@testing-library/react";
import { PreOnboardingFlow } from "@/components/features/onboarding/PreOnboardingFlow";

jest.mock("@/components/features/onboarding/OnboardingStepGraphic", () => ({
  OnboardingStepGraphic: () => <div aria-hidden="true" />,
}));
jest.mock("@/lib/analytics", () => ({ trackEvent: jest.fn() }));

it("moves focus into the installed-app onboarding dialog when it opens", () => {
  render(<PreOnboardingFlow onFinish={jest.fn()} onSkip={jest.fn()} />);
  const dialog = screen.getByRole("dialog", { name: "Welcome to Sports Trivia" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog).toHaveFocus();
});
