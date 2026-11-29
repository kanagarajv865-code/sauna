import fs from "node:fs";
import path from "node:path";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { reapExpiredHolds } from "@privesauna/booking-engine";
import { checkDatabaseHealth, prisma } from "@privesauna/db";
import { getSwitchoverStatus, parseEnv } from "@privesauna/shared";
import { parseRedisConnectionOptions, QUEUE_NAMES } from "./queues";

const rootEnvPath = path.resolve(process.cwd(), "../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(rootEnvPath)) {
  process.loadEnvFile(rootEnvPath);
}

function logJson(level: "info" | "warn" | "error", event: string, data?: Record<string, unknown>) {
  const payload = {
    ts: new Date().toISOString(),
    service: "eigensauna-worker",
    level,
    event,
    ...(data ?? {}),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

async function verifyConnectivity(redisUrl: string): Promise<{
  redisPing: string;
  dbHealth: Awaited<ReturnType<typeof checkDatabaseHealth>>;
}> {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 5000,
    lazyConnect: true,
  });

  try {
    await redis.connect();
    const redisPing = await redis.ping();
    const dbHealth = await checkDatabaseHealth(prisma);
    return { redisPing, dbHealth };
  } finally {
    await redis.quit().catch(() => {
      redis.disconnect();
    });
  }
}

async function main() {
  const env = parseEnv();
  const isOneShotCheck = process.argv.includes("--check");
  const switchover = getSwitchoverStatus(env);

  logJson("info", "worker_boot", {
    mode: isOneShotCheck ? "check" : "daemon",
    switchover,
  });

  const { redisPing, dbHealth } = await verifyConnectivity(env.REDIS_URL);
  logJson("info", "connectivity_verified", {
    redisPing,
    dbConnected: dbHealth.connected,
    extensions: dbHealth.extensions,
  });

  if (!dbHealth.connected) {
    throw new Error(`PostgreSQL unreachable: ${dbHealth.error ?? "unknown error"}`);
  }

  if (isOneShotCheck) {
    await prisma.$disconnect();
    return;
  }

  const connection = parseRedisConnectionOptions(env.REDIS_URL);

  const healthQueue = new Queue(QUEUE_NAMES.HEALTH_PING, { connection });
  const holdReaperQueue = new Queue(QUEUE_NAMES.HOLD_EXPIRY_REAPER, { connection });

  const healthWorker = new Worker(
    QUEUE_NAMES.HEALTH_PING,
    async (job) => {
      const db = await checkDatabaseHealth(prisma);
      logJson("info", "health_ping_processed", {
        jobId: job.id,
        dbConnected: db.connected,
        extensions: db.extensions,
      });
      return { ok: db.connected, checkedAt: new Date().toISOString() };
    },
    { connection, concurrency: 2 },
  );

  const holdReaperWorker = new Worker(
    QUEUE_NAMES.HOLD_EXPIRY_REAPER,
    async (job) => {
      const result = await reapExpiredHolds({ client: prisma });
      logJson("info", "hold_reaper_tick_complete", {
        jobId: job.id,
        expiredHoldCount: result.expiredHoldCount,
        expiredBookingCount: result.expiredBookingCount,
        refreshedSuiteDates: result.refreshedSuiteDates,
      });
      return result;
    },
    { connection, concurrency: 1 },
  );

  await healthQueue.upsertJobScheduler(
    "foundation-heartbeat",
    { every: 60_000 },
    { name: "heartbeat", data: { source: "scheduler-shell" } },
  );

  await holdReaperQueue.upsertJobScheduler(
    "hold-expiry-reaper-schedule",
    { every: 60_000 },
    { name: "reap-expired-holds", data: { source: "booking-engine" } },
  );

  logJson("info", "worker_ready", {
    activeQueues: [QUEUE_NAMES.HEALTH_PING, QUEUE_NAMES.HOLD_EXPIRY_REAPER],
    reservedQueues: [
      QUEUE_NAMES.CALENDAR_INBOUND,
      QUEUE_NAMES.CALENDAR_OUTBOUND,
      QUEUE_NAMES.CALENDAR_RECONCILE,
      QUEUE_NAMES.CALENDAR_WATCH_RENEW,
      QUEUE_NAMES.PAYMENT_WEBHOOK_PROCESSOR,
      QUEUE_NAMES.NOTIFICATIONS,
      QUEUE_NAMES.BILLING_PAYOUTS,
    ],
  });

  const shutdown = async (signal: string) => {
    logJson("info", "worker_shutdown_start", { signal });
    await Promise.allSettled([
      healthWorker.close(),
      holdReaperWorker.close(),
      healthQueue.close(),
      holdReaperQueue.close(),
      prisma.$disconnect(),
    ]);
    logJson("info", "worker_shutdown_complete", { signal });
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (error) => {
  logJson("error", "worker_fatal_error", {
    message: error instanceof Error ? error.message : String(error),
  });
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
