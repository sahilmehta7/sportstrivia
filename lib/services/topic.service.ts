import { Prisma, SearchContext } from "@prisma/client";
import { cache } from "react";
import { buildPublicQuizWhereClause } from "@/lib/dto/quiz-filters.dto";
import { prisma } from "@/lib/db";
import { recordSearchQuery } from "@/lib/services/search-query.service";

/**
 * In-memory cache for topic hierarchies
 * Cache duration: 5 minutes
 */
interface TopicCache {
  descendants: Map<string, string[]>;
  lastUpdated: number;
}

const CACHE_DURATION = 30 * 60 * 1000; // 30 minutes in milliseconds (topics rarely change)

let topicCache: TopicCache | null = null;

/**
 * Check if cache is valid
 */
function isCacheValid(): boolean {
  if (!topicCache) return false;
  return Date.now() - topicCache.lastUpdated < CACHE_DURATION;
}

/**
 * Build topic hierarchy cache
 * Fetches all topics once and builds a map of parent -> descendants
 */
async function buildTopicCache(): Promise<TopicCache> {
  const allTopics = await prisma.topic.findMany({
    select: {
      id: true,
      parentId: true,
    },
  });

  // Build adjacency list
  const children = new Map<string, string[]>();

  for (const topic of allTopics) {
    if (topic.parentId) {
      const siblings = children.get(topic.parentId) || [];
      siblings.push(topic.id);
      children.set(topic.parentId, siblings);
    }
  }

  // Build descendants map (includes all nested children)
  const descendants = new Map<string, string[]>();

  // Build each descendant set without recursion so malformed cycles terminate.
  for (const topic of allTopics) {
    const visited = new Set([topic.id]);
    const pending = [...(children.get(topic.id) ?? [])];
    while (pending.length > 0) {
      const childId = pending.pop()!;
      if (visited.has(childId)) continue;
      visited.add(childId);
      pending.push(...(children.get(childId) ?? []));
    }
    visited.delete(topic.id);
    descendants.set(topic.id, [...visited]);
  }

  return {
    descendants,
    lastUpdated: Date.now(),
  };
}

/**
 * Get all descendant topic IDs for a given topic ID (cached)
 * Returns an empty array if the topic has no descendants
 */
export async function getDescendantTopicIds(topicId: string): Promise<string[]> {
  if (!isCacheValid()) {
    topicCache = await buildTopicCache();
  }

  return topicCache!.descendants.get(topicId) || [];
}

/**
 * Get all descendant topic IDs for multiple parent topics (batch operation)
 * Returns a map of parentId -> descendantIds[]
 */
export async function getDescendantTopicIdsForMultiple(
  topicIds: string[]
): Promise<Map<string, string[]>> {
  if (!isCacheValid()) {
    topicCache = await buildTopicCache();
  }

  const result = new Map<string, string[]>();

  for (const topicId of topicIds) {
    result.set(topicId, topicCache!.descendants.get(topicId) || []);
  }

  return result;
}

/**
 * Public discovery uses semantic sport nodes, not the number of roots.
 * Cache only within a server render; the visibility predicate is time-sensitive.
 */
const getSportDiscovery = cache(async () => {
  const [topics, eligibleQuizzes] = await Promise.all([
    prisma.topic.findMany({
      select: {
        id: true, name: true, slug: true, parentId: true,
        description: true, displayEmoji: true, schemaType: true,
      },
    }),
    prisma.quiz.findMany({
      where: buildPublicQuizWhereClause({}),
      select: { id: true },
    }),
  ]);
  const byId = new Map(topics.map(topic => [topic.id, topic]));
  const sportsContainers = new Set(topics.filter(topic =>
    topic.parentId === null && topic.slug === "sports"
  ).map(topic => topic.id));
  const counts = new Map<string, Set<string>>();
  const childCounts = new Map<string, number>();

  for (const topic of topics) {
    if (topic.parentId) {
      childCounts.set(topic.parentId, (childCounts.get(topic.parentId) ?? 0) + 1);
    }
  }

  // Match the public topic query: ancestor-aware configs and question pools,
  // plus exact tag-slug matches. Collapse pairs in PostgreSQL before transfer.
  const batchSize = 1000;
  for (let offset = 0; offset < eligibleQuizzes.length; offset += batchSize) {
    const ids = eligibleQuizzes.slice(offset, offset + batchSize).map(quiz => quiz.id);
    const memberships = await prisma.$queryRaw<Array<{
      quizId: string; topicId: string; includeAncestors: boolean;
    }>>(Prisma.sql`
      WITH eligible AS (
        SELECT unnest(ARRAY[${Prisma.join(ids)}]::text[]) AS "quizId"
      )
      SELECT c."quizId", c."topicId", true AS "includeAncestors"
      FROM "QuizTopicConfig" c JOIN eligible e ON e."quizId" = c."quizId"
      UNION
      SELECT p."quizId", q."topicId", true AS "includeAncestors"
      FROM "QuizQuestionPool" p
      JOIN eligible e ON e."quizId" = p."quizId"
      JOIN "Question" q ON q.id = p."questionId"
      UNION
      SELECT r."quizId", t.id AS "topicId", false AS "includeAncestors"
      FROM "QuizTagRelation" r JOIN eligible e ON e."quizId" = r."quizId"
      JOIN "QuizTag" tag ON tag.id = r."tagId"
      JOIN "Topic" t ON t.slug = tag.slug
    `);
    for (const { quizId, topicId, includeAncestors } of memberships) {
      const visited = new Set<string>();
      let current = byId.get(topicId);
      while (current && !visited.has(current.id)) {
        visited.add(current.id);
        const quizIds = counts.get(current.id) ?? new Set<string>();
        quizIds.add(quizId);
        counts.set(current.id, quizIds);
        current = includeAncestors && current.parentId ? byId.get(current.parentId) : undefined;
      }
    }
  }

  const withCounts = (topic: (typeof topics)[number]) => ({
    ...topic,
    _count: {
      quizTopicConfigs: counts.get(topic.id)?.size ?? 0,
      children: childCounts.get(topic.id) ?? 0,
    },
  });
  const hubs = topics.filter(topic =>
    !sportsContainers.has(topic.id) && (
      topic.schemaType === "SPORT" ||
      (topic.schemaType === "NONE" && topic.parentId !== null && sportsContainers.has(topic.parentId)) ||
      (topic.parentId === null && topic.slug === "general" &&
        topic.schemaType === "NONE" && (counts.get(topic.id)?.size ?? 0) > 0)
    )
  ).map(withCounts).sort((a, b) => a.name.localeCompare(b.name));

  const hubIds = new Set(hubs.map(hub => hub.id));
  const children = topics.flatMap(topic => {
    const parent = topic.parentId ? byId.get(topic.parentId) : undefined;
    if (!parent || !hubIds.has(parent.id) || !counts.get(topic.id)?.size || hubIds.has(topic.id)) return [];
    return [{ ...withCounts(topic), parent: { name: parent.name, slug: parent.slug } }];
  }).sort((a, b) => a.parent.name.localeCompare(b.parent.name) || a.name.localeCompare(b.name));

  return { hubs, children };
});

export async function getRootTopics() {
  return (await getSportDiscovery()).hubs;
}

export async function getFeaturedTopics(limit = 6) {
  return (await getRootTopics())
    .filter(topic => topic._count.quizTopicConfigs > 0)
    .sort((a, b) => b._count.quizTopicConfigs - a._count.quizTopicConfigs || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export async function getL2TopicsForPopularSports() {
  return (await getSportDiscovery()).children;
}

/**
 * Get topic IDs including the parent and all descendants
 */
export async function getTopicIdsWithDescendants(topicId: string): Promise<string[]> {
  const descendants = await getDescendantTopicIds(topicId);
  return [topicId, ...descendants];
}

/**
 * Invalidate the topic cache
 * Call this when topics are created, updated, or deleted
 */
export function invalidateTopicCache(): void {
  topicCache = null;
}

/**
 * Get topic hierarchy for display purposes (uncached, for admin)
 */
export async function getTopicHierarchy(topicId: string) {
  const topic = await prisma.topic.findUnique({
    where: { id: topicId },
    include: {
      parent: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      children: {
        select: {
          id: true,
          name: true,
          slug: true,
          level: true,
        },
      },
    },
  });

  return topic;
}

/**
 * Fetch topic tree with all descendants (recursive, uncached)
 * Use this sparingly - prefer cached getDescendantTopicIds for performance
 */
export async function getTopicTree(rootParentId: string | null = null): Promise<any[]> {
  // Fetch all topics in one go to avoid N+1 recursive queries
  // We explicitly select fields to avoid over-fetching
  const allTopics = await prisma.topic.findMany({
    orderBy: { order: "asc" },
    include: {
      _count: {
        select: {
          children: true,
          questions: true,
        },
      },
    },
  });

  // Create a map for O(1) lookups
  const topicMap = new Map<string, any>();
  allTopics.forEach((topic) => {
    topicMap.set(topic.id, { ...topic, children: [] });
  });

  // Build the tree structure
  const rootNodes: any[] = [];

  allTopics.forEach((topic) => {
    const node = topicMap.get(topic.id);
    if (topic.parentId) {
      const parent = topicMap.get(topic.parentId);
      if (parent) {
        parent.children.push(node);
      }
    } else {
      rootNodes.push(node);
    }
  });

  // If a specific parent ID was requested, return its children
  if (rootParentId) {
    // If the parent is in our map, return its children
    const specificParent = topicMap.get(rootParentId);
    return specificParent ? specificParent.children : [];
  }

  // Otherwise return top-level roots
  return rootNodes;
}

interface SearchTopicsInput {
  query: string;
  page?: number;
  limit?: number;
}

interface SearchTopicsOptions {
  telemetryUserId?: string;
  telemetryEnabled?: boolean;
}

const MAX_TOPIC_SEARCH_LIMIT = 50;

export async function searchTopics(
  input: SearchTopicsInput,
  options: SearchTopicsOptions = {}
) {
  const { query, page = 1, limit = 20 } = input;
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return {
      topics: [],
      pagination: {
        page: 1,
        limit,
        total: 0,
        pages: 0,
      },
    };
  }

  const take = Math.min(Math.max(limit, 1), MAX_TOPIC_SEARCH_LIMIT);
  const currentPage = Math.max(page, 1);
  const skip = (currentPage - 1) * take;

  // Use full-text search with ranking for better performance and relevance
  // First, get topic IDs matching the search query with ranking
  const searchResults = await prisma.$queryRaw<Array<{ id: string; rank: number }>>`
    SELECT 
      t.id,
      ts_rank(t.fts, plainto_tsquery('english', ${trimmedQuery})) as rank
    FROM "Topic" t
    WHERE t.fts @@ plainto_tsquery('english', ${trimmedQuery})
    ORDER BY rank DESC, t.level ASC, t.name ASC
    LIMIT ${take}
    OFFSET ${skip}
  `;

  const totalResult = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint as count
    FROM "Topic"
    WHERE fts @@ plainto_tsquery('english', ${trimmedQuery})
  `;

  const total = Number(totalResult[0]?.count || 0);
  const topicIds = searchResults.map((r) => r.id);

  // Fetch full topic records with relations
  const topics = await prisma.topic.findMany({
    where: {
      id: { in: topicIds },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      level: true,
      parent: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      _count: {
        select: {
          quizTopicConfigs: true,
        },
      },
    },
  });

  // Reorder topics to match full-text search ranking (highest rank first)
  const topicMap = new Map(topics.map((t) => [t.id, t]));
  const orderedTopics = topicIds
    .map((id) => topicMap.get(id))
    .filter((t): t is NonNullable<typeof t> => t !== undefined);

  if (options.telemetryEnabled !== false) {
    await recordSearchQuery({
      query: trimmedQuery,
      context: SearchContext.TOPIC,
      resultCount: total,
      userId: options.telemetryUserId,
    });
  }

  return {
    topics: orderedTopics,
    pagination: {
      page: currentPage,
      limit: take,
      total,
      pages: Math.ceil(total / take),
    },
  };
}

/**
 * Merge one topic into another
 * Transfers all questions, quiz configs, user stats, and children to the destination topic
 */
export async function mergeTopics(sourceId: string, destinationId: string) {
  if (sourceId === destinationId) {
    throw new Error("Cannot merge a topic into itself");
  }

  return await prisma.$transaction(async (tx) => {
    // 1. Verify topics exist
    const [source, destination] = await Promise.all([
      tx.topic.findUnique({ where: { id: sourceId } }),
      tx.topic.findUnique({ where: { id: destinationId } }),
    ]);

    if (!source) throw new Error("Source topic not found");
    if (!destination) throw new Error("Destination topic not found");

    // 2. Move Questions
    await tx.question.updateMany({
      where: { topicId: sourceId },
      data: { topicId: destinationId },
    });

    // 3. Move QuizTopicConfigs (Handling unique constraints)
    const sourceConfigs = await tx.quizTopicConfig.findMany({
      where: { topicId: sourceId },
    });

    for (const config of sourceConfigs) {
      const existingConfig = await tx.quizTopicConfig.findUnique({
        where: {
          quizId_topicId_difficulty: {
            quizId: config.quizId,
            topicId: destinationId,
            difficulty: config.difficulty,
          },
        },
      });

      if (existingConfig) {
        // Merge question counts
        await tx.quizTopicConfig.update({
          where: { id: existingConfig.id },
          data: {
            questionCount: existingConfig.questionCount + config.questionCount,
          },
        });
        // Delete the old one
        await tx.quizTopicConfig.delete({ where: { id: config.id } });
      } else {
        // Move it
        await tx.quizTopicConfig.update({
          where: { id: config.id },
          data: { topicId: destinationId },
        });
      }
    }

    // 4. Move UserTopicStats (Handling unique constraints)
    const sourceStats = await tx.userTopicStats.findMany({
      where: { topicId: sourceId },
    });

    for (const stats of sourceStats) {
      const existingStats = await tx.userTopicStats.findUnique({
        where: {
          userId_topicId: {
            userId: stats.userId,
            topicId: destinationId,
          },
        },
      });

      if (existingStats) {
        // Merge stats
        await tx.userTopicStats.update({
          where: { id: existingStats.id },
          data: {
            questionsAnswered: existingStats.questionsAnswered + stats.questionsAnswered,
            questionsCorrect: existingStats.questionsCorrect + stats.questionsCorrect,
            // Simple average for averageTime might be inaccurate but acceptable for now
            averageTime: (existingStats.averageTime + stats.averageTime) / 2,
            currentStreak: Math.max(existingStats.currentStreak, stats.currentStreak),
            lastAnsweredAt: stats.lastAnsweredAt && existingStats.lastAnsweredAt
              ? (stats.lastAnsweredAt > existingStats.lastAnsweredAt ? stats.lastAnsweredAt : existingStats.lastAnsweredAt)
              : (stats.lastAnsweredAt || existingStats.lastAnsweredAt),
            // Recalculate success rate
            successRate: (existingStats.questionsAnswered + stats.questionsAnswered) > 0
              ? (existingStats.questionsCorrect + stats.questionsCorrect) / (existingStats.questionsAnswered + stats.questionsAnswered)
              : 0
          },
        });
        // Delete the old one
        await tx.userTopicStats.delete({ where: { id: stats.id } });
      } else {
        // Move it
        await tx.userTopicStats.update({
          where: { id: stats.id },
          data: { topicId: destinationId },
        });
      }
    }

    // 5. Move child topics and update levels
    // Calculate level shift: destination.level - source.level
    // Example: Moving S (L2) to D (L1). S children were L3. New parent D is L1. Children become L2.
    // Shift = 1 - 2 = -1. Old L3 + (-1) = L2. Correct.
    // Example: Moving S (L1) to D (L3). S children were L2. New parent D is L3. Children become L4.
    // Shift = 3 - 1 = +2. Old L2 + (+2) = L4. Correct.
    const levelShift = destination.level - source.level;

    // Get all descendants to update their levels in one go
    // We use the service function which might use cache, but for IDs structure it should be fine
    // or we could fetch them fresh. To be safe in transaction, we might want fresh,
    // but getDescendantTopicIds is efficient. Let's use it.
    const descendantIds = await getDescendantTopicIds(sourceId);

    if (descendantIds.length > 0) {
      await tx.topic.updateMany({
        where: { id: { in: descendantIds } },
        data: {
          level: { increment: levelShift },
        },
      });
    }

    // now reparent the direct children
    await tx.topic.updateMany({
      where: { parentId: sourceId },
      data: { parentId: destinationId },
    });

    // 6. Delete source topic
    await tx.topic.delete({
      where: { id: sourceId },
    });

    // 7. Invalidate cache
    invalidateTopicCache();

    return { success: true };
  }, {
    timeout: 60000, // Increase timeout to 60s for large merges
    maxWait: 10000,
  });
}
