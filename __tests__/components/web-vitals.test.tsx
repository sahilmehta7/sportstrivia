import { render } from "@testing-library/react";
import { useReportWebVitals } from "next/web-vitals";
import { WebVitals } from "@/components/shared/WebVitals";
import { trackEvent } from "@/lib/analytics";

jest.mock("next/web-vitals", () => ({ useReportWebVitals: jest.fn() }));
jest.mock("@/lib/analytics", () => ({ trackEvent: jest.fn() }));

test("reports navigation groups and explicit units without including IDs or search strings", () => {
  const entries = jest.fn().mockReturnValue([{ name: "https://example.test/quizzes/cup/results/private-id?token=hidden" }]);
  Object.defineProperty(performance, "getEntriesByType", { configurable: true, value: entries });
  render(<WebVitals />);
  const report = jest.mocked(useReportWebVitals).mock.calls[0][0];
  const emit = (name: string, value: number) => report({ name, value } as Parameters<typeof report>[0]);
  emit("CLS", 0.123);
  expect(trackEvent).toHaveBeenCalledWith("web_vital", {
    metric_name: "CLS", landing_group: "quiz_results", value: 123, metric_unit: "thousandths", non_interaction: true,
  });
  entries.mockReturnValue([{ name: "https://example.test/quizzes?sport=cricket" }]);
  emit("LCP", 1587.7);
  expect(trackEvent).toHaveBeenLastCalledWith("web_vital", expect.objectContaining({
    metric_name: "LCP", landing_group: "quizzes", value: 1588, metric_unit: "ms",
  }));
  emit("FID", 8);
  emit("INP", NaN);
  entries.mockReturnValue([{ name: "https://example.test/admin" }]);
  emit("TTFB", 23);
  expect(trackEvent).toHaveBeenCalledTimes(2);
});
