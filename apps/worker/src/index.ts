import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Redis } from "ioredis";
import { checkDatabaseHealth, prisma } from "@privesauna/db";
import { getSwitchoverStatus, parseEnv } from "@privesauna/shared";
import { QUEUE_NAMES } from "./queues";
import { createWorkerRuntime, logJson } from "./runtime";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, "../../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(rootEnvPath)) {
  process.loadEnvFile(rootEnvPath);
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("\uFEFF")) {
      const cleanKey = key.slice(1);
      if (cleanKey && process.env[cleanKey] === undefined) {
        process.env[cleanKey] = process.env[key];
      }
      delete process.env[key];
    }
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

  const runtime = await createWorkerRuntime({
    env,
    client: prisma,
    log: logJson,
  });

  logJson("info", "worker_ready", {
    activeQueues: [
      QUEUE_NAMES.HEALTH_PING,
      QUEUE_NAMES.HOLD_EXPIRY_REAPER,
      QUEUE_NAMES.CALENDAR_INBOUND,
      QUEUE_NAMES.CALENDAR_OUTBOUND,
      QUEUE_NAMES.CALENDAR_RECONCILE,
      QUEUE_NAMES.CALENDAR_WATCH_RENEW,
      QUEUE_NAMES.PAYMENT_WEBHOOK_PROCESSOR,
      QUEUE_NAMES.NOTIFICATIONS,
    ],
    reservedQueues: [QUEUE_NAMES.BILLING_PAYOUTS],
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logJson("info", "worker_shutdown_start", { signal });
    await runtime.close();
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
