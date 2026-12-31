import { render, screen, within } from "@testing-library/react";
import { TopicBreadcrumbs, getTopicBreadcrumbs } from "@/components/topics/TopicBreadcrumbs";

it("links sport hubs back to the actual public sports index rather than the generic storage root", () => {
  const crumbs = getTopicBreadcrumbs({ name: "Cricket", slug: "cricket", parent: { name: "Sports", slug: "sports" } });
  render(<TopicBreadcrumbs breadcrumbs={crumbs} />);
  const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  expect(within(nav).getByRole("link", { name: "Sports topics" })).toHaveAttribute("href", "/topics");
  expect(within(nav).getByText("Cricket")).toHaveAttribute("aria-current", "page");
  expect(within(nav).queryByRole("link", { name: "Sports" })).not.toBeInTheDocument();
  expect(crumbs.map(({ url }) => url)).toEqual(["/", "/topics", "/topics/cricket"]);
});

it("keeps the immediate parent topic's canonical slug for a subtopic", () => {
  render(<TopicBreadcrumbs breadcrumbs={getTopicBreadcrumbs({
    name: "Football World Cup",
    slug: "world-cup",
    parent: { name: "Football", slug: "football-soccer" },
  })} />);
  expect(screen.getByRole("link", { name: "Football" })).toHaveAttribute("href", "/topics/football-soccer");
  expect(screen.getByText("Football World Cup")).toHaveAttribute("aria-current", "page");
});
