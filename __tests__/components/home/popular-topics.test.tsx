import { render, screen, within } from "@testing-library/react";
import { PopularTopics } from "@/components/home/PopularTopics";
import { prisma } from "@/lib/db";
import { getFeaturedTopics } from "@/lib/services/topic.service";

jest.mock("@/lib/db", () => ({ prisma: { topic: { findMany: jest.fn() } } }));
jest.mock("@/lib/services/topic.service", () => ({ getFeaturedTopics: jest.fn() }));

it("shows the shared discovery counts and links for actual sports, without a popularity claim", async () => {
  jest.mocked(prisma.topic.findMany).mockResolvedValue([]);
  jest.mocked(getFeaturedTopics).mockResolvedValue([
    { id: "cricket", name: "Cricket", slug: "cricket", parentId: "sports", description: null, displayEmoji: null, schemaType: "SPORT", _count: { quizTopicConfigs: 17, children: 3 } },
    { id: "football", name: "Football", slug: "football", parentId: "sports", description: null, displayEmoji: null, schemaType: "SPORT", _count: { quizTopicConfigs: 1, children: 1 } },
  ]);
  render(await PopularTopics());
  const cricket = screen.getByRole("link", { name: /Cricket/ });
  expect(cricket).toHaveAttribute("href", "/topics/cricket");
  expect(within(cricket).getByText("17 quizzes")).toBeInTheDocument();
  const football = screen.getByRole("link", { name: /Football/ });
  expect(football).toHaveAttribute("href", "/topics/football");
  expect(within(football).getByText("1 quiz")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "All sports topics" })).toHaveAttribute("href", "/topics");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(prisma.topic.findMany).not.toHaveBeenCalled();
});
