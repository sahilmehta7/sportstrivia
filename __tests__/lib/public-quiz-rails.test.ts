import { getPublicQuizSportRails, PUBLIC_SPORT_RAIL_SIZE } from "@/lib/services/public-quiz.service";
import { prisma } from "@/lib/db";

jest.mock("@/lib/db", () => ({ prisma: { quiz: { groupBy: jest.fn(), findMany: jest.fn() } } }));
jest.mock("@/lib/services/topic.service", () => ({ getTopicIdsWithDescendants: jest.fn() }));
jest.mock("@/lib/services/search-query.service", () => ({ recordSearchQuery: jest.fn() }));

test("catalogue rails aggregate aliases and use bounded queries with the public availability predicate", async () => {
  const now = new Date("2026-12-31T00:00:00Z");
  (prisma.quiz.groupBy as jest.Mock).mockResolvedValue([
    { sport: "Soccer", _count: { _all: 19 } },
    { sport: "Football", _count: { _all: 4 } },
    { sport: "American Football", _count: { _all: 2 } },
    { sport: null, _count: { _all: 17 } },
  ]);
  (prisma.quiz.findMany as jest.Mock).mockResolvedValue([]);
  const rails = await getPublicQuizSportRails(now);
  expect(rails.map(({ sport, total }) => [sport, total])).toEqual([
    ["American Football", 2], ["Football", 23], ["Mixed", 17],
  ]);
  const fields = (prisma.quiz.findMany as jest.Mock).mock.calls[0][0].select;
  expect(fields).not.toHaveProperty("tags");
  expect(fields._count.select).toEqual({ attempts: true });
  const countWhere = (prisma.quiz.groupBy as jest.Mock).mock.calls[0][0].where;
  expect(countWhere).toMatchObject({ status: "PUBLISHED", isPublished: true, AND: [
    { OR: [{ startTime: null }, { startTime: { lte: now } }] },
    { OR: [{ endTime: null }, { endTime: { gte: now } }] },
  ] });
  expect(prisma.quiz.findMany).toHaveBeenCalledTimes(3);
  expect(prisma.quiz.findMany).toHaveBeenCalledWith(expect.objectContaining({
    take: PUBLIC_SPORT_RAIL_SIZE, where: { AND: [countWhere, { OR: [{ sport: { in: ["Soccer", "Football"] } }] }] },
  }));
  expect(prisma.quiz.findMany).toHaveBeenCalledWith(expect.objectContaining({
    take: PUBLIC_SPORT_RAIL_SIZE, where: { AND: [countWhere, { OR: [{ sport: null }] }] },
  }));
});
