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
