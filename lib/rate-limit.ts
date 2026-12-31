import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"

// In-memory rate limit store as fallback when Redis is unavailable
type RateLimitEntry = { count: number; resetAt: number };
const inMemoryStores = new WeakMap<Ratelimit, Map<string, RateLimitEntry>>();
const MAX_FALLBACK_IDENTIFIERS = 10_000;

// Cleanup old entries periodically (every minute)
const CLEANUP_INTERVAL = 60_000;
const lastCleanupByStore = new WeakMap<Map<string, RateLimitEntry>, number>();

function cleanupInMemoryStore(store: Map<string, RateLimitEntry>) {
  const now = Date.now();
  if (now - (lastCleanupByStore.get(store) ?? 0) < CLEANUP_INTERVAL) return;

  for (const [key, value] of store.entries()) {
    if (value.resetAt <= now) {
      store.delete(key);
    }
  }
  lastCleanupByStore.set(store, now);
}

// Check if Redis is configured
function isRedisConfigured(): boolean {
  return !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

// Create a no-op rate limiter for development when Redis is not configured
const noOpRateLimiter = {
  limit: async () => ({
    success: true,
    limit: Infinity,
    remaining: Infinity,
    reset: Date.now() + 60000,
  }),
} as unknown as Ratelimit;

// In production, force callers into explicit fallback behavior when Redis is unavailable.
const unavailableRateLimiter = () => ({
  limit: async () => {
    throw new Error("RATE_LIMIT_UNAVAILABLE");
  },
}) as unknown as Ratelimit;

// Helper to create rate limiters with fallback
function createRateLimiter(profile: string, requests: number, window: `${number} ${"s" | "m" | "h" | "d"}`): Ratelimit {
  if (isRedisConfigured()) {
    try {
      return new Ratelimit({
        redis: Redis.fromEnv(),
        limiter: Ratelimit.slidingWindow(requests, window),
        prefix: `sportstrivia:${process.env.VERCEL_ENV ?? process.env.NODE_ENV}:${profile}`,
        analytics: false,
      });
    } catch (error) {
      if (process.env.NODE_ENV === "development") {
        console.warn("[rate-limit] Failed to initialize rate limiter, using no-op:", error);
        return noOpRateLimiter;
      }
      console.error("[rate-limit] Failed to initialize rate limiter in production");
      return unavailableRateLimiter();
    }
  }

  // Without Redis, only development can run fail-open.
  if (process.env.NODE_ENV === "development") {
    console.warn("[rate-limit] Redis not configured, using no-op rate limiter");
    return noOpRateLimiter;
  }
  if (profile === "search") console.warn("[rate-limit] Redis not configured; public reads use bounded instance-local fallback");
  return unavailableRateLimiter();
}

// Create rate limiters for different endpoints
export const authRateLimiter = createRateLimiter("auth", 10, "1 m"); // 10 requests per minute
export const apiRateLimiter = createRateLimiter("api", 100, "1 m"); // 100 requests per minute
export const adminRateLimiter = createRateLimiter("admin", 50, "1 m"); // 50 requests per minute
export const searchRateLimiter = createRateLimiter("search", 30, "1 m"); // 30 search requests per minute
export const searchSuggestionsRateLimiter = createRateLimiter("searchSuggestions", 60, "1 m"); // 60 suggestion requests per minute

/**
 * Check rate limit with in-memory fallback
 * 
 * When Redis fails:
 * - Development: Allow all requests (fail open)
 * - Production: Use in-memory fallback with same limits
 */
export async function checkRateLimit(
  identifier: string,
  limiter: Ratelimit,
  fallbackConfig?: { maxRequests: number; windowMs: number }
): Promise<{ success: boolean; limit: number; remaining: number; reset: number }> {
  try {
    const { success, limit, remaining, reset, reason } = await limiter.limit(identifier);
    if (reason === "timeout") throw new Error("RATE_LIMIT_TIMEOUT");
    return { success, limit, remaining, reset };
  } catch (error) {
    // If rate limiting fails (e.g., Redis unavailable)
    if (process.env.NODE_ENV === "development") {
      // In development, just allow the request
      console.warn("[rate-limit] Rate limiting failed, allowing request:", error);
      return { success: true, limit: Infinity, remaining: Infinity, reset: Date.now() + 60000 };
    }

    // In production, use in-memory fallback to maintain some rate limiting
    return checkInMemoryRateLimit(identifier, limiter, fallbackConfig);
  }
}

/**
 * In-memory rate limiting fallback for when Redis is unavailable
 */
function checkInMemoryRateLimit(
  identifier: string,
  limiter: Ratelimit,
  config?: { maxRequests: number; windowMs: number }
): { success: boolean; limit: number; remaining: number; reset: number } {
  // Cleanup old entries periodically
  let store = inMemoryStores.get(limiter);
  if (!store) {
    store = new Map();
    inMemoryStores.set(limiter, store);
  }
  cleanupInMemoryStore(store);

  const maxRequests = config?.maxRequests ?? 100;
  const windowMs = config?.windowMs ?? 60000;
  const now = Date.now();

  const entry = store.get(identifier);

  if (!entry || entry.resetAt <= now) {
    if (!entry && store.size >= MAX_FALLBACK_IDENTIFIERS) {
      return { success: false, limit: maxRequests, remaining: 0, reset: now + windowMs };
    }
    // New window
    store.set(identifier, { count: 1, resetAt: now + windowMs });
    return {
      success: true,
      limit: maxRequests,
      remaining: maxRequests - 1,
      reset: now + windowMs
    };
  }

  if (entry.count >= maxRequests) {
    // Rate limited
    return {
      success: false,
      limit: maxRequests,
      remaining: 0,
      reset: entry.resetAt
    };
  }

  // Increment and allow
  entry.count++;
  return {
    success: true,
    limit: maxRequests,
    remaining: maxRequests - entry.count,
    reset: entry.resetAt
  };
}

/**
 * Stricter rate limit check that fails closed (denies on error)
 * Use for sensitive endpoints like authentication
 */
export async function checkRateLimitStrict(
  identifier: string,
  limiter: Ratelimit
): Promise<{ success: boolean; limit: number; remaining: number; reset: number }> {
  try {
    const { success, limit, remaining, reset, reason } = await limiter.limit(identifier);
    if (reason === "timeout") throw new Error("RATE_LIMIT_TIMEOUT");
    return { success, limit, remaining, reset };
  } catch {
    console.error("[rate-limit] Strict check failed, denying request");
    // Fail closed - deny the request if we can't verify rate limit
    return {
      success: false,
      limit: 0,
      remaining: 0,
      reset: Date.now() + 60000
    };
  }
}
