import crypto from "node:crypto";
import { Redis } from "ioredis";

const UNLOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

let sharedRedisClient: Redis | null = null;

function getRedisClient(redisUrl: string): Redis {
  if (!sharedRedisClient) {
    sharedRedisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    // Prevent unhandled error event crashes if Redis is momentarily unavailable.
    sharedRedisClient.on("error", () => undefined);
  }
  return sharedRedisClient;
}

export async function closeBookingEngineRedis(): Promise<void> {
  if (sharedRedisClient) {
    const client = sharedRedisClient;
    sharedRedisClient = null;
    await client.quit().catch(() => {
      client.disconnect();
    });
  }
}

export interface SlotMutexResult {
  acquired: boolean;
  release: () => Promise<void>;
}

/**
 * Optional fast-fail Redis mutex scoped to `(suiteId, slotKey)`.
 * Strictly an edge-contention optimization — PostgreSQL `pg_advisory_xact_lock`
 * + `EXCLUDE USING gist` remain the authoritative double-booking guarantee.
 * Never fails a request if Redis is unreachable.
 */
export async function tryAcquireOptionalSlotMutex(input: {
  redisUrl?: string;
  suiteId: string;
  slotKey: string;
  ttlMs?: number;
}): Promise<SlotMutexResult> {
  if (!input.redisUrl) {
    return { acquired: true, release: async () => undefined };
  }

  const key = `lock:suite:${input.suiteId}:${input.slotKey}`;
  const token = crypto.randomUUID();
  const ttlMs = input.ttlMs ?? 5_000;

  try {
    const client = getRedisClient(input.redisUrl);
    if (client.status === "wait") {
      await client.connect();
    }
    const result = await client.set(key, token, "PX", ttlMs, "NX");
    if (result !== "OK") {
      return { acquired: false, release: async () => undefined };
    }

    return {
      acquired: true,
      release: async () => {
        await client.eval(UNLOCK_LUA, 1, key, token).catch(() => undefined);
      },
    };
  } catch {
    // Degrade gracefully to PostgreSQL authoritative concurrency control.
    return { acquired: true, release: async () => undefined };
  }
}

const RATE_LIMIT_SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - window

redis.call("ZREMRANGEBYSCORE", key, "-inf", cutoff)
local current = redis.call("ZCARD", key)

if limit > 0 and current >= limit then
  local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
  local resetAt = now + window
  if oldest[2] then
    resetAt = tonumber(oldest[2]) + window
  end
  local ttl = math.max(1, resetAt - now)
  redis.call("PEXPIRE", key, ttl)
  return { current + 1, ttl }
end

redis.call("ZADD", key, now, member)
redis.call("PEXPIRE", key, window)
local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
local resetAt = now + window
if oldest[2] then
  resetAt = tonumber(oldest[2]) + window
end
local ttl = math.max(1, resetAt - now)
return { current + 1, ttl }
`;

export async function incrementRedisRateLimitWindow(input: {
  redisUrl: string;
  key: string;
  windowMs: number;
  nowMs?: number;
  limit?: number;
}): Promise<{ count: number; resetAtMs: number } | null> {
  const nowMs = input.nowMs ?? Date.now();
  const limit = input.limit && input.limit > 0 ? Math.floor(input.limit) : 0;
  const member = `${nowMs}:${crypto.randomUUID()}`;
  try {
    const client = getRedisClient(input.redisUrl);
    if (client.status === "wait") {
      await client.connect();
    }
    const raw = (await client.eval(
      RATE_LIMIT_SLIDING_WINDOW_LUA,
      1,
      `rl:${input.key}`,
      String(nowMs),
      String(input.windowMs),
      String(limit),
      member,
    )) as [number, number];
    const count = Number(raw[0]);
    const ttlMs = Math.max(1, Number(raw[1]));
    return { count, resetAtMs: nowMs + ttlMs };
  } catch {
    return null;
  }
}

export async function checkRedisHealth(
  redisUrl: string,
): Promise<{ connected: boolean; latencyMs: number | null }> {
  const startedAt = Date.now();
  try {
    const client = getRedisClient(redisUrl);
    if (client.status === "wait") {
      await client.connect();
    }
    const pong = await client.ping();
    return {
      connected: pong === "PONG",
      latencyMs: Date.now() - startedAt,
    };
  } catch {
    return {
      connected: false,
      latencyMs: null,
    };
  }
}
