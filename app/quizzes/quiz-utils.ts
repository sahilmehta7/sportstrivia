import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { isPersonalizedHomeEnabled } from "@/lib/feature-flags";
import { getInterestProfileForUser } from "@/lib/services/interest-profile.service";
import { getTodaysGame } from "@/lib/services/daily-game.service";
import { getMaxGuesses, getGameTypeDisplayName, getISTDateString, DailyGameType } from "@/lib/utils/daily-game-logic";
import type { PublicQuizFilters } from "@/lib/dto/quiz-filters.dto";
import type { ShowcaseFilterGroup } from "@/components/showcase/ui/FilterBar";
import { Difficulty } from "@prisma/client";

export const DEFAULT_PAGE_SIZE = 12;

const sportEmojiMap: Record<string, string> = {
    Cricket: "🏏",
    Football: "⚽",
    Basketball: "🏀",
    Tennis: "🎾",
    "Formula 1": "🏎️",
    Olympics: "🏅",
    Rugby: "🏉",
    Golf: "⛳",
    Baseball: "⚾",
    Hockey: "🏒",
};

export type SearchParams = {
    [key: string]: string | string[] | undefined;
};

export interface DailyGameData {
    gameId: string;
    gameType: DailyGameType;
    displayName: string;
    gameNumber: number;
    isCompleted: boolean;
    solved?: boolean;
    guessCount?: number;
    maxGuesses: number;
}

export interface ContinuePlayingRailItem {
    id: string;
    title: string;
    slug: string;
    lastPlayedLabel: string;
    streak: number;
    daysOfWeek: boolean[];
}

interface AttemptForContinueRail {
    id: string;
    completedAt: Date | null;
    quiz: {
        slug: string;
        title: string;
        recurringType?: string | null;
    };
}

// Helper to get daily game data for the hero
export async function getDailyGameData(userId?: string): Promise<DailyGameData | null> {
    try {
        const game = await getTodaysGame(userId);
        if (!game) return null;

        const maxGuesses = getMaxGuesses(game.gameType);
        const isCompleted = !!(game.userAttempt?.solved ||
            (game.userAttempt?.guessCount ?? 0) >= maxGuesses);

        // Calculate game number
        const startDate = new Date('2026-01-26');
        const today = new Date(getISTDateString());
        const gameNumber = Math.floor((today.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;

        return {
            gameId: game.id,
            gameType: game.gameType,
            displayName: getGameTypeDisplayName(game.gameType),
            gameNumber,
            isCompleted,
            solved: game.userAttempt?.solved ?? undefined,
            guessCount: game.userAttempt?.guessCount ?? undefined,
            maxGuesses,
        };
    } catch (error) {
        console.error("Error fetching daily game data:", error);
        return null;
    }
}

export function getParamValue(value: string | string[] | undefined): string | undefined {
    if (Array.isArray(value)) {
        return value[0];
    }
    return value ?? undefined;
}

const PUBLIC_FILTER_KEYS = ["page", "limit", "sport", "search", "difficulty", "tag", "topic", "minDuration", "maxDuration", "minRating", "sortBy", "sortOrder"] as const;

export function hasPublicQuizFilters(params: SearchParams): boolean {
    return PUBLIC_FILTER_KEYS.some(key => Boolean(getParamValue(params[key])?.trim()));
}

export function publicQuizPageHref(params: SearchParams, page: number): string {
    const query = new URLSearchParams();
    for (const key of PUBLIC_FILTER_KEYS) {
        const value = getParamValue(params[key]);
        if (value && key !== "page") query.set(key, value);
    }
    query.set("page", String(page));
    return `/quizzes?${query.toString()}`;
}

export function parsePublicFilters(searchParams: SearchParams): PublicQuizFilters {
    const pageParam = getParamValue(searchParams.page);
    const limitParam = getParamValue(searchParams.limit);
    const minDurationParam = getParamValue(searchParams.minDuration);
    const maxDurationParam = getParamValue(searchParams.maxDuration);
    const minRatingParam = getParamValue(searchParams.minRating);

    const requestedPage = Number(pageParam);
    const page = Number.isSafeInteger(requestedPage) ? Math.min(100000, Math.max(1, requestedPage)) : 1;
    const limitValue = limitParam
        ? Math.max(1, parseInt(limitParam, 10) || DEFAULT_PAGE_SIZE)
        : DEFAULT_PAGE_SIZE;
    const limit = Math.min(limitValue, 50);

    const difficultyValue = getParamValue(searchParams.difficulty);
    const difficultyParam =
        difficultyValue && Object.values(Difficulty).includes(difficultyValue as Difficulty)
            ? (difficultyValue as Difficulty)
            : undefined;

    const sortByValue = getParamValue(searchParams.sortBy);
    const sortByParam =
        sortByValue && ["popularity", "rating", "createdAt"].includes(sortByValue)
            ? (sortByValue as "popularity" | "rating" | "createdAt")
            : "createdAt";

    const sortOrderValue = getParamValue(searchParams.sortOrder);
    const sortOrderParam = sortOrderValue === "asc" || sortOrderValue === "desc" ? sortOrderValue : "desc";

    const durationSeconds = (value: string | undefined, round: (n: number) => number) =>
        value && Number.isFinite(Number(value))
            ? Math.min(2147483647, Math.max(0, round(Number(value) * 60)))
            : undefined;
    const rating = minRatingParam ? Number(minRatingParam) : NaN;

    return {
        page,
        limit,
        search: getParamValue(searchParams.search),
        sport: getParamValue(searchParams.sport),
        difficulty: difficultyParam,
        tag: getParamValue(searchParams.tag),
        topic: getParamValue(searchParams.topic),
        minDuration: durationSeconds(minDurationParam, Math.ceil),
        maxDuration: durationSeconds(maxDurationParam, Math.floor),
        minRating: Number.isFinite(rating) && rating >= 0 && rating <= 5 ? rating : undefined,
        sortBy: sortByParam,
        sortOrder: sortOrderParam,
    };
}

export const loadTopicsWithQuizCounts = unstable_cache(
    async () => {
        // Check for single root
        const rootCount = await prisma.topic.count({ where: { parentId: null } });
        const isSingleRoot = rootCount === 1;

        // Fetch level 0 topics (or level 1 if single root)
        const topics = await prisma.topic.findMany({
            where: isSingleRoot ? { parent: { parentId: null } } : { parentId: null },
            select: {
                id: true,
                name: true,
                slug: true,
                quizTopicConfigs: {
                    select: { quizId: true },
                    where: {
                        quiz: { isPublished: true, status: "PUBLISHED" },
                    },
                },
                children: {
                    select: {
                        id: true,
                        quizTopicConfigs: {
                            select: { quizId: true },
                            where: {
                                quiz: { isPublished: true, status: "PUBLISHED" },
                            },
                        },
                        children: {
                            select: {
                                id: true,
                                quizTopicConfigs: {
                                    select: { quizId: true },
                                    where: {
                                        quiz: { isPublished: true, status: "PUBLISHED" },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });

        return topics
            .map((topic) => {
                const quizIds = new Set<string>();

                // Level 0/1
                topic.quizTopicConfigs.forEach((c) => quizIds.add(c.quizId));

                // Level 1/2
                topic.children.forEach((child) => {
                    child.quizTopicConfigs.forEach((c) => quizIds.add(c.quizId));

                    // Level 2/3
                    child.children.forEach((grandchild) => {
                        grandchild.quizTopicConfigs.forEach((c) => quizIds.add(c.quizId));
                    });
                });

                return {
                    id: topic.id,
                    name: topic.name,
                    slug: topic.slug,
                    quizCount: quizIds.size,
                };
            })
            .filter((topic) => topic.quizCount > 0)
            .sort((a, b) => b.quizCount - a.quizCount);
    },
    ["quizzes-page-topics-with-counts"],
    {
        revalidate: 3600, // Cache for 1 hour
        tags: ["topics", "quizzes"],
    }
);

export async function getFilterGroups(searchParams: SearchParams): Promise<ShowcaseFilterGroup[]> {
    const topicsWithCounts = await loadTopicsWithQuizCounts();
    const topicParam = getParamValue(searchParams.topic);

    const categoryOptions = [
        { value: "all", label: "All Sports" },
        ...topicsWithCounts
            .filter((topic) => Object.keys(sportEmojiMap).includes(topic.name))
            .map((topic) => ({
                value: topic.slug,
                label: topic.name,
                emoji: sportEmojiMap[topic.name] || "🏆",
                count: topic.quizCount,
            })),
    ];

    return [
        {
            id: "category",
            label: "Category",
            options: categoryOptions,
            activeValue: topicParam || "all",
        },
    ];
}

export async function getPersonalizedTopicSlug(userId?: string): Promise<string | undefined> {
    if (!userId) return undefined;

    if (isPersonalizedHomeEnabled()) {
        const interestProfile = await getInterestProfileForUser(userId);
        const personalizedCandidate = interestProfile.follows[0] ?? interestProfile.explicit[0];
        if (personalizedCandidate?.slug) {
            return personalizedCandidate.slug;
        }
    }

    const topTopicStat = await prisma.userTopicStats.findFirst({
        where: {
            userId,
            questionsAnswered: { gt: 0 },
            topic: {
                OR: [
                    {
                        quizTopicConfigs: {
                            some: {
                                quiz: {
                                    isPublished: true,
                                    status: "PUBLISHED",
                                },
                            },
                        },
                    },
                    {
                        questions: {
                            some: {
                                quizPools: {
                                    some: {
                                        quiz: {
                                            isPublished: true,
                                            status: "PUBLISHED",
                                        },
                                    },
                                },
                            },
                        },
                    },
                ],
            },
        },
        orderBy: [{ questionsAnswered: "desc" }, { updatedAt: "desc" }],
        select: {
            topic: {
                select: {
                    slug: true,
                },
            },
        },
    });

    return topTopicStat?.topic.slug;
}

export function buildContinuePlayingItemsFromAttempts(
    attempts: AttemptForContinueRail[],
    limit = 5
): ContinuePlayingRailItem[] {
    const eligibleAttempts = attempts.filter(
        (attempt) =>
            Boolean(attempt.completedAt) &&
            Boolean(attempt.quiz?.slug) &&
            Boolean(attempt.quiz?.title) &&
            attempt.quiz?.recurringType &&
            attempt.quiz.recurringType !== "NONE"
    );

    if (eligibleAttempts.length === 0) return [];

    const groupedByQuiz = new Map<
        string,
        {
            id: string;
            title: string;
            slug: string;
            dates: number[];
            lastCompletedAt: number;
        }
    >();

    for (const attempt of eligibleAttempts) {
        const completedAt = new Date(attempt.completedAt as Date);
        const dayTs = new Date(completedAt).setHours(0, 0, 0, 0);
        const ts = completedAt.getTime();
        const quizSlug = attempt.quiz.slug;
        const existing = groupedByQuiz.get(quizSlug) ?? {
            id: attempt.id,
            title: attempt.quiz.title,
            slug: quizSlug,
            dates: [],
            lastCompletedAt: 0,
        };

        existing.dates.push(dayTs);
        existing.lastCompletedAt = Math.max(existing.lastCompletedAt, ts);
        groupedByQuiz.set(quizSlug, existing);
    }

    const last7DayEpochs = Array.from({ length: 7 }).map((_, index) => {
        const day = new Date();
        day.setDate(day.getDate() - (6 - index));
        day.setHours(0, 0, 0, 0);
        return day.getTime();
    });

    return Array.from(groupedByQuiz.values())
        .sort((a, b) => b.lastCompletedAt - a.lastCompletedAt)
        .slice(0, limit)
        .map((item) => {
            const uniqueDaysDesc = Array.from(new Set(item.dates)).sort((a, b) => b - a);
            const daysOfWeek = last7DayEpochs.map((dayTs) => uniqueDaysDesc.includes(dayTs));

            let streak = 0;
            if (uniqueDaysDesc.length > 0) {
                streak = 1;
                for (let index = 1; index < uniqueDaysDesc.length; index += 1) {
                    if (uniqueDaysDesc[index - 1] - uniqueDaysDesc[index] === 86400000) {
                        streak += 1;
                    } else {
                        break;
                    }
                }
            }

            return {
                id: item.id,
                title: item.title,
                slug: item.slug,
                lastPlayedLabel: new Intl.DateTimeFormat("en-US", {
                    dateStyle: "medium",
                }).format(new Date(item.lastCompletedAt)),
                streak,
                daysOfWeek,
            };
        });
}
