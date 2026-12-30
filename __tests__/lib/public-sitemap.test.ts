import sitemap from "@/app/sitemap";
import { prisma } from "@/lib/db";
import { getCanonicalUrl } from "@/lib/next-seo-config";

jest.mock("@/lib/db", () => ({
  prisma: {
    quiz: { findMany: jest.fn() },
    topic: { findMany: jest.fn() },
    gridQuiz: { findMany: jest.fn() },
    collection: { findMany: jest.fn() },
  },
}));

const updatedAt = new Date("2026-12-20T00:00:00Z");
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.quiz.findMany).mockResolvedValue([{ slug: "messi", updatedAt }] as never);
  jest.mocked(prisma.topic.findMany).mockResolvedValue([{ slug: "football", updatedAt }] as never);
  jest.mocked(prisma.gridQuiz.findMany).mockResolvedValue([{ slug: "football-grid", updatedAt }] as never);
  jest.mocked(prisma.collection.findMany).mockResolvedValue([{ slug: "football-legends", updatedAt }] as never);
});

test("includes canonical public content and published collections, not private challenges or the utility leaderboard", async () => {
  const entries = await sitemap();
  expect(entries.map(entry => entry.url)).toEqual([
    "/", "/quizzes", "/grids", "/topics", "/collections",
    "/quizzes/messi", "/topics/football", "/grids/football-grid", "/collections/football-legends",
  ].map(getCanonicalUrl));
  expect(entries.find(entry => entry.url === getCanonicalUrl("/"))?.lastModified).toBeUndefined();
  expect(entries.find(entry => entry.url === getCanonicalUrl("/quizzes/messi"))?.lastModified).toEqual(updatedAt);
  expect(prisma.quiz.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { isPublished: true, status: "PUBLISHED" } }));
  expect(prisma.topic.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { indexEligible: true } }));
  expect(prisma.gridQuiz.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "PUBLISHED" } }));
  expect(prisma.collection.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { status: "PUBLISHED", quizzes: { some: { quiz: { isPublished: true, status: "PUBLISHED" } } } },
  }));
});

test("does not silently publish a partial sitemap after a database failure", async () => {
  jest.mocked(prisma.quiz.findMany).mockRejectedValueOnce(new Error("Database unavailable"));
  await expect(sitemap()).rejects.toThrow("Database unavailable");
});

test("omits a collection directory with no eligible collections", async () => {
  jest.mocked(prisma.collection.findMany).mockResolvedValueOnce([]);
  expect((await sitemap()).map(entry => entry.url)).not.toContain(getCanonicalUrl("/collections"));
});
