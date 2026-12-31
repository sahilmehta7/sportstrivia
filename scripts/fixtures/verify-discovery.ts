import assert from "node:assert/strict";

async function main() {
  // Prevent accidental verification writes against a normal or remote DB.
  const url = new URL(process.env.DATABASE_URL || "postgresql://fixture:fixture@127.0.0.1:55439/postgres?sslmode=disable");
  if (url.hostname !== "127.0.0.1" || url.username !== "fixture" || url.pathname !== "/postgres") {
    throw new Error("Use the disposable loopback fixture database");
  }
  process.env.DATABASE_URL = url.toString();
  process.env.DIRECT_URL = url.toString();
  process.env.PRISMA_RUNTIME_USE_DIRECT_URL = "false";
  const { prisma } = await import("@/lib/db");
  try {
    const marker = await prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM "DiscoveryFixtureMarker"`;
    assert.deepEqual(marker.map(row => row.name), ["sportstrivia-discovery-fixture"]);
    const { getRootTopics, getFeaturedTopics } = await import("@/lib/services/topic.service");
    const { getPublicQuizList, getPublicQuizSportRails } = await import("@/lib/services/public-quiz.service");
    const hubs = await getRootTopics();
    assert.deepEqual(hubs.map(h => h.slug), ["american-football", "badminton", "cricket", "football", "tennis"]);
    const cricket = hubs.find(h => h.slug === "cricket");
    assert.equal(cricket?._count.quizTopicConfigs, 4); // config-only, pool-only, overlap, exact tag
    assert.equal((await getFeaturedTopics())[0].slug, "cricket");
    const cricketQuizzes = await getPublicQuizList({ topic: "cricket" }, { telemetryEnabled: false });
    assert.equal(cricketQuizzes.pagination.total, 4);
    assert.deepEqual(cricketQuizzes.quizzes.map(q => q.id).sort(), ["cricket-config", "cricket-overlap", "cricket-pool", "cricket-tag"]);
    const football = await getPublicQuizList({ sport: "Soccer" }, { telemetryEnabled: false });
    assert.equal(football.filters.sport, "Football");
    assert.deepEqual(football.quizzes.map(q => q.id).sort(), ["football-a", "football-b", "football-c"]);
    for (const sortBy of ["createdAt", "rating", "popularity"] as const) {
      const first = await getPublicQuizList({ sport: "Football", page: 1, limit: 2, sortBy }, { telemetryEnabled: false });
      const second = await getPublicQuizList({ sport: "Football", page: 2, limit: 2, sortBy }, { telemetryEnabled: false });
      assert.equal(second.pagination.pages, 2);
      assert.equal(second.quizzes.length, 1);
      const ids = [...first.quizzes, ...second.quizzes].map(q => q.id);
      assert.deepEqual(ids.sort(), ["football-a", "football-b", "football-c"]);
    }
    const lowerCase = await getPublicQuizList({ sport: "american football" }, { telemetryEnabled: false });
    assert.deepEqual(lowerCase.quizzes.map(q => q.id), ["nfl-a"]);
    console.log("PASS: live SQL union, ancestor counts, exact-tag scope, publication windows, alias filter and page boundaries");

    const fixturePrefix = "fixture-catalogue-volume-";
    await prisma.quiz.createMany({
      data: Array.from({ length: 14 }, (_, index) => ({
        id: fixturePrefix + index, slug: fixturePrefix + index, title: "Fixture " + index,
        sport: index % 2 ? "Football" : "Soccer", status: "PUBLISHED", isPublished: true, seoKeywords: [],
      })),
    });
    try {
      const rails = await getPublicQuizSportRails();
      const footballRail = rails.find(rail => rail.sport === "Football");
      assert.equal(footballRail?.total, 17);
      assert.equal(footballRail?.items.length, 12);
      assert.equal(rails.find(rail => rail.sport === "American Football")?.total, 1);
      assert.ok(footballRail?.items.every(quiz => quiz.sport !== "American Football"));
      assert.equal((await getPublicQuizList({ sport: "Football", page: 2 }, { telemetryEnabled: false })).quizzes.length, 5);
    } finally {
      await prisma.quiz.deleteMany({ where: { id: { startsWith: fixturePrefix } } });
    }
    console.log("PASS: bounded sport previews, accurate alias counts and full pagination");

    // Change pool membership on the isolated fixture and check both read paths.
    await prisma.quizQuestionPool.delete({ where: { id: "p1" } });
    try {
      assert.equal((await getRootTopics()).find(h => h.slug === "cricket")?._count.quizTopicConfigs, 3);
      assert.equal((await getPublicQuizList({ topic: "cricket" }, { telemetryEnabled: false })).pagination.total, 3);
    } finally {
      await prisma.quizQuestionPool.create({ data: { id: "p1", quizId: "cricket-pool", questionId: "q1", order: 1 } });
    }
    console.log("PASS: pool membership mutation refreshes both counts and topic listing");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
