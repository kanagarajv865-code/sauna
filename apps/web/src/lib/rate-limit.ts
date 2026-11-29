import { incrementRedisRateLimitWindow } from "@privesauna/booking-engine";
import {
  ApiError,
  buildRateLimitHeaders,
  createMemoryRateLimitStore,
  evaluateRateLimit,
  extractClientIp,
  parseEnv,
  type RateLimitDecision,
  type RateLimitStore,
} from "@privesauna/shared";

const fallbackMemoryStore = createMemoryRateLimitStore();

function createHybridRateLimitStore(redisUrl: string): RateLimitStore {
  return {
    async increment(key: string, windowMs: number, nowMs: number) {
      const redisResult = await incrementRedisRateLimitWindow({
        redisUrl,
        key,
        windowMs,
        nowMs,
      });
      if (redisResult) {
        return redisResult;
      }
      return fallbackMemoryStore.increment(key, windowMs, nowMs);
    },
  };
}

export async function checkRequestRateLimit(input: {
  request: Request;
  scope: string;
  limit: number;
  windowMs: number;
  subjectKey?: string;
}): Promise<RateLimitDecision> {
  const env = parseEnv();
  const subject = input.subjectKey ?? extractClientIp(input.request.headers);
  const store = createHybridRateLimitStore(env.REDIS_URL);

  return evaluateRateLimit({
    store,
    key: `${input.scope}:${subject}`,
    limit: input.limit,
    windowMs: input.windowMs,
  });
}

export async function enforceRateLimit(input: {
  request: Request;
  scope: string;
  limit: number;
  windowMs: number;
  subjectKey?: string;
}): Promise<RateLimitDecision> {
  const decision = await checkRequestRateLimit(input);
  if (!decision.allowed) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Te veel verzoeken in korte tijd. Probeer het over enkele seconden opnieuw.",
      {
        retryAfterSec: decision.retryAfterSec,
        limit: decision.limit,
        remaining: decision.remaining,
        resetAtMs: decision.resetAtMs,
        headers: buildRateLimitHeaders(decision),
      },
    );
  }
  return decision;
}
