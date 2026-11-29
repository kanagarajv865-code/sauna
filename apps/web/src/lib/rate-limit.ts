import crypto from "node:crypto";
import { NextResponse } from "next/server";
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

const MAX_MEMORY_SCOPES = 200;
const scopedFallbackStores = new Map<string, RateLimitStore>();
const overflowFallbackStore = createMemoryRateLimitStore(5_000);

function getFallbackStoreForScope(scope: string): RateLimitStore {
  const existing = scopedFallbackStores.get(scope);
  if (existing) {
    return existing;
  }
  if (scopedFallbackStores.size >= MAX_MEMORY_SCOPES) {
    return overflowFallbackStore;
  }
  const store = createMemoryRateLimitStore(5_000);
  scopedFallbackStores.set(scope, store);
  return store;
}

function createHybridRateLimitStore(redisUrl: string, scope: string): RateLimitStore {
  const fallbackStore = getFallbackStoreForScope(scope);
  return {
    async increment(key: string, windowMs: number, nowMs: number, limit?: number) {
      const redisResult = await incrementRedisRateLimitWindow({
        redisUrl,
        key,
        windowMs,
        nowMs,
        ...(limit === undefined ? {} : { limit }),
      });
      if (redisResult) {
        return redisResult;
      }
      return fallbackStore.increment(key, windowMs, nowMs, limit);
    },
  };
}

/**
 * Hashes sensitive identifiers (email, session token, iCal token) before they
 * enter Redis rate-limit keys so PII/secrets never appear in Redis keyspace.
 */
export function hashRateLimitSubject(value: string): string {
  return crypto
    .createHash("sha256")
    .update(value.trim().toLowerCase())
    .digest("hex")
    .slice(0, 24);
}

export interface RateLimitCheckInput {
  request: Request;
  scope: string;
  limit: number;
  windowMs: number;
  subjectKey?: string;
}

export async function checkRequestRateLimit(
  input: RateLimitCheckInput,
): Promise<RateLimitDecision> {
  const env = parseEnv();
  const subject = input.subjectKey ?? extractClientIp(input.request.headers);
  const store = createHybridRateLimitStore(env.REDIS_URL, input.scope);

  return evaluateRateLimit({
    store,
    key: `${input.scope}:${subject}`,
    limit: input.limit,
    windowMs: input.windowMs,
  });
}

export function buildRateLimitApiError(
  decision: RateLimitDecision,
  message = "Te veel verzoeken in korte tijd. Probeer het over enkele seconden opnieuw.",
): ApiError {
  return new ApiError(429, "RATE_LIMITED", message, {
    retryAfterSec: decision.retryAfterSec,
    limit: decision.limit,
    remaining: decision.remaining,
    resetAtMs: decision.resetAtMs,
    headers: buildRateLimitHeaders(decision),
  });
}

export function buildRateLimitNextResponse(
  decision: RateLimitDecision,
  message = "Te veel verzoeken in korte tijd. Probeer het over enkele seconden opnieuw.",
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "RATE_LIMITED",
        message,
        details: { retryAfterSec: decision.retryAfterSec },
      },
    },
    {
      status: 429,
      headers: buildRateLimitHeaders(decision),
    },
  );
}

export async function enforceRateLimit(
  input: RateLimitCheckInput,
): Promise<RateLimitDecision> {
  const decision = await checkRequestRateLimit(input);
  if (!decision.allowed) {
    throw buildRateLimitApiError(decision);
  }
  return decision;
}

/**
 * Evaluates multiple rate-limit dimensions (e.g. per-IP + per-user/email/resource)
 * and rejects as soon as any dimension exceeds its quota.
 */
export async function enforceRateLimits(
  checks: RateLimitCheckInput[],
): Promise<RateLimitDecision[]> {
  const decisions: RateLimitDecision[] = [];
  for (const check of checks) {
    const decision = await enforceRateLimit(check);
    decisions.push(decision);
  }
  return decisions;
}
