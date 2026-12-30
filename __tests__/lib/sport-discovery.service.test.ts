/** @jest-environment node */
import { TopicSchemaType } from "@prisma/client";
import { getRootTopics, getFeaturedTopics, getL2TopicsForPopularSports, getTopicIdsWithDescendants, invalidateTopicCache } from "@/lib/services/topic.service";
import { prisma } from "@/lib/db";
import { getPublicQuizList } from "@/lib/services/public-quiz.service";

jest.mock("@/lib/db", () => ({ prisma: {
  topic: { findMany: jest.fn(), count: jest.fn() },
  quiz: { findMany: jest.fn(), count: jest.fn() },
  $queryRaw: jest.fn(),
} }));
jest.mock("@/lib/services/search-query.service", () => ({ recordSearchQuery: jest.fn() }));

const topic = (id: string, name: string, parentId: string | null, schemaType: TopicSchemaType = "NONE") => ({
  id, name, slug: id, parentId, schemaType, description: null, displayEmoji: null,
});
const topics = [
  topic("sports", "Sports", null),
  topic("general", "General", null),
  topic("cricket", "Cricket", "sports", "SPORT"),
  topic("football-soccer", "Football (Soccer)", "sports", "SPORT"),
  topic("badminton", "Badminton", "sports"),
  topic("club", "Club", "sports", "SPORTS_TEAM"),
  topic("tennis", "Tennis", null, "SPORT"),
  topic("ipl", "IPL", "cricket", "SPORTS_EVENT"),
  topic("finals", "Finals", "ipl"),
  topic("orphan", "Orphan", "missing"),
  topic("cycle", "Cycle", "cycle"),
];
const now = new Date("2026-12-30T12:00:00Z");

describe("public sport discovery", () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
    jest.mocked(prisma.topic.findMany).mockResolvedValue(topics as never);
    jest.mocked(prisma.topic.count).mockResolvedValue(2);
    const memberships = [
      { quizId: "a", topicId: "cricket" },
      { quizId: "a", topicId: "ipl" },
      { quizId: "a", topicId: "finals" },
      { quizId: "b", topicId: "finals" },
      { quizId: "c", topicId: "football-soccer" },
      { quizId: "d", topicId: "badminton" },
      { quizId: "e", topicId: "tennis" },
      { quizId: "f", topicId: "cycle" },
      { quizId: "g", topicId: "orphan" },
      { quizId: "h", topicId: "club" },
    ];
    jest.mocked(prisma.quiz.findMany).mockResolvedValue(memberships.map(m => ({ id: m.quizId })) as never);
    jest.mocked(prisma.$queryRaw).mockResolvedValue(memberships.map(m => ({ ...m, includeAncestors: true })));
    invalidateTopicCache();
  });
  afterEach(() => jest.useRealTimers());

  it("exposes actual sports including TOP-level SPORT and legacy children, not containers or teams", async () => {
    const hubs = await getRootTopics();
    expect(hubs.map(t => t.slug)).toEqual(["badminton", "cricket", "football-soccer", "tennis"]);
  });

  it("deduplicates playable quiz memberships across every depth", async () => {
    const hubs = await getRootTopics();
    expect(hubs.find(t => t.id === "cricket")?._count.quizTopicConfigs).toBe(2);
    expect(prisma.quiz.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { isPublished: true, status: "PUBLISHED", AND: [
        { OR: [{ startTime: null }, { startTime: { lte: now } }] },
        { OR: [{ endTime: null }, { endTime: { gte: now } }] },
      ] },
    }));
  });

  it("counts pool-only quizzes and exact tag matches, but does not propagate child tags", async () => {
    jest.mocked(prisma.$queryRaw).mockResolvedValue([
      { quizId: "a", topicId: "cricket", includeAncestors: true },
      { quizId: "a", topicId: "ipl", includeAncestors: true },
      { quizId: "pool-only", topicId: "finals", includeAncestors: true },
      { quizId: "tag-only", topicId: "cricket", includeAncestors: false },
      { quizId: "child-tag", topicId: "ipl", includeAncestors: false },
    ]);
    const hubs = await getRootTopics();
    expect(hubs.find(t => t.id === "cricket")?._count.quizTopicConfigs).toBe(3);
    expect(jest.mocked(prisma.$queryRaw).mock.calls[0][0]).toEqual(expect.objectContaining({
      sql: expect.stringContaining('"QuizQuestionPool"'),
    }));
  });

  it("does not recurse indefinitely when a topic hierarchy contains a cycle", async () => {
    expect(await getTopicIdsWithDescendants("cycle")).toEqual(["cycle"]);
  });

  it("echoes the canonical selected sport to match public filter options", async () => {
    jest.mocked(prisma.quiz.findMany).mockResolvedValue([]);
    jest.mocked(prisma.quiz.count).mockResolvedValue(0);
    const result = await getPublicQuizList({ sport: "Soccer" });
    expect(result.filters.sport).toBe("Football");
  });

  it("features only populated hubs ranked by distinct quiz count and exposes populated sport children", async () => {
    jest.mocked(prisma.$queryRaw).mockResolvedValue([
      { quizId: "a", topicId: "cricket", includeAncestors: true },
      { quizId: "b", topicId: "finals", includeAncestors: true },
      { quizId: "c", topicId: "football-soccer", includeAncestors: true },
    ]);
    expect((await getFeaturedTopics()).map(t => t.id)).toEqual(["cricket", "football-soccer"]);
    expect((await getL2TopicsForPopularSports()).map(t => [t.id, t._count.quizTopicConfigs])).toContainEqual(["ipl", 1]);
  });
});
