import fs from "node:fs";
import path from "node:path";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { reapExpiredHolds } from "@privesauna/booking-engine";
import {
  evaluateStaleConnections,
  processCalendarOutboxJob,
  renewExpiringWebhooks,
  sweepPendingCalendarOutbox,
  syncInboundConnection,
} from "@privesauna/calendar-sync";
import { checkDatabaseHealth, prisma } from "@privesauna/db";
import { createEmailAdapter, sweepDueNotifications } from "@privesauna/notifications";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  reconcileStalePayments,
} from "@privesauna/payments";
import { getSwitchoverStatus, parseEnv } from "@privesauna/shared";
import { parseRedisConnectionOptions, QUEUE_NAMES } from "./queues";

const rootEnvPath = path.resolve(process.cwd(), "../../.env");
if (fs.existsSync(rootEnvPath)) {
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
  const calendarInboundQueue = new Queue(QUEUE_NAMES.CALENDAR_INBOUND, { connection });
  const calendarOutboundQueue = new Queue(QUEUE_NAMES.CALENDAR_OUTBOUND, { connection });
  const calendarReconcileQueue = new Queue(QUEUE_NAMES.CALENDAR_RECONCILE, { connection });
  const calendarWatchRenewQueue = new Queue(QUEUE_NAMES.CALENDAR_WATCH_RENEW, { connection });
  const paymentQueue = new Queue(QUEUE_NAMES.PAYMENT_WEBHOOK_PROCESSOR, { connection });
  const notificationsQueue = new Queue(QUEUE_NAMES.NOTIFICATIONS, { connection });

  const notificationsWorker = new Worker(
    QUEUE_NAMES.NOTIFICATIONS,
    async (job) => {
      const result = await sweepDueNotifications({
        client: prisma,
        adapter: createEmailAdapter(env),
        appUrl: env.NEXT_PUBLIC_APP_URL,
      });
      if (
        result.reminders24hSent > 0 ||
        result.reminders2hSent > 0 ||
        result.reviewInvitesSent > 0 ||
        result.pendingDelivered > 0
      ) {
        logJson("info", "notifications_sweep_complete", { jobId: job.id, ...result });
      }
      return result;
    },
    { connection, concurrency: 1 },
  );

  const paymentWorker = new Worker(
    QUEUE_NAMES.PAYMENT_WEBHOOK_PROCESSOR,
    async (job) => {
      const result = await reconcileStalePayments({
        provider: createPaymentProvider(env),
        storage: createObjectStorageWriter(env),
        olderThan: new Date(Date.now() - 15 * 60_000),
      });
      logJson("info", "payment_reconcile_tick_complete", { jobId: job.id, ...result });
      return result;
    },
    { connection, concurrency: 1 },
  );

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

  const calendarInboundWorker = new Worker(
    QUEUE_NAMES.CALENDAR_INBOUND,
    async (job) => {
      const { connectionId, forceFullReconcile } = job.data as {
        connectionId: string;
        forceFullReconcile?: boolean;
      };
      const summary = await syncInboundConnection({
        connectionId,
        ...(forceFullReconcile !== undefined ? { forceFullReconcile } : {}),
        client: prisma,
      });
      logJson(
        summary.conflictsDetected > 0 || summary.status === "FAILED" ? "warn" : "info",
        "calendar_inbound_sync_complete",
        { jobId: job.id, ...summary },
      );
      return summary;
    },
    { connection, concurrency: 5 },
  );

  const calendarOutboundWorker = new Worker(
    QUEUE_NAMES.CALENDAR_OUTBOUND,
    async (job) => {
      const data = (job.data ?? {}) as { outboxJobId?: string };
      if (data.outboxJobId) {
        const result = await processCalendarOutboxJob({
          jobId: data.outboxJobId,
          client: prisma,
        });
        logJson(
          result.status === "DEAD_LETTER" ? "error" : "info",
          "calendar_outbound_job_processed",
          { queueJobId: job.id, ...result },
        );
        return result;
      }

      const sweep = await sweepPendingCalendarOutbox({ client: prisma });
      if (sweep.processedCount > 0) {
        logJson("info", "calendar_outbox_sweep_complete", {
          jobId: job.id,
          ...sweep,
        });
      }
      return sweep;
    },
    { connection, concurrency: 4 },
  );

  const calendarReconcileWorker = new Worker(
    QUEUE_NAMES.CALENDAR_RECONCILE,
    async (job) => {
      const mode = (job.data as { mode?: "all" | "ical" })?.mode ?? "all";
      const stale = await evaluateStaleConnections({ client: prisma });
      const activeConnections = await prisma.calendarConnection.findMany({
        where: {
          healthStatus: { in: ["HEALTHY", "DEGRADED", "STALE"] },
          ...(mode === "ical" ? { provider: "ICAL" } : {}),
        },
        select: { id: true },
      });

      for (const conn of activeConnections) {
        await calendarInboundQueue.add(
          "reconcile-connection",
          { connectionId: conn.id },
          {
            jobId: `cal-inbound-${conn.id}-${Math.floor(Date.now() / 60_000)}`,
            removeOnComplete: 50,
            removeOnFail: 100,
          },
        );
      }

      logJson("info", "calendar_reconcile_enqueued", {
        jobId: job.id,
        mode,
        markedStaleCount: stale.markedStaleCount,
        enqueuedConnections: activeConnections.length,
      });

      return {
        mode,
        markedStaleCount: stale.markedStaleCount,
        enqueuedConnections: activeConnections.length,
      };
    },
    { connection, concurrency: 1 },
  );

  const calendarWatchRenewWorker = new Worker(
    QUEUE_NAMES.CALENDAR_WATCH_RENEW,
    async (job) => {
      const result = await renewExpiringWebhooks({ client: prisma });
      logJson("info", "calendar_watch_renew_complete", {
        jobId: job.id,
        ...result,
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

  if (env.PAYMENTS_PROVIDER === "mollie") {
    await paymentQueue.upsertJobScheduler(
      "payment-stale-reconcile",
      { every: 5 * 60_000 },
      { name: "reconcile-stale-payments", data: {} },
    );
  }

  // Outbox sweeper ensures guaranteed outbound propagation even if API couldn't reach Redis
  await calendarOutboundQueue.upsertJobScheduler(
    "calendar-outbox-sweeper",
    { every: 30_000 },
    { name: "sweep-outbox", data: {} },
  );

  // Poll iCal feeds every 5 minutes (with natural execution jitter)
  await calendarReconcileQueue.upsertJobScheduler(
    "calendar-ical-poll",
    { every: 5 * 60_000 },
    { name: "poll-ical", data: { mode: "ical" } },
  );

  // Full periodic delta reconciliation + staleness enforcement every 15 minutes
  await calendarReconcileQueue.upsertJobScheduler(
    "calendar-periodic-reconcile",
    { every: 15 * 60_000 },
    { name: "reconcile-all", data: { mode: "all" } },
  );

  // Renew Google (<48h) and Microsoft (<36h) push subscriptions every 12 hours
  await calendarWatchRenewQueue.upsertJobScheduler(
    "calendar-watch-renewal",
    { every: 12 * 60 * 60_000 },
    { name: "renew-watches", data: {} },
  );

  // Sweep booking reminders (24h & 2h), review invites, and queued emails every 5 minutes
  await notificationsQueue.upsertJobScheduler(
    "notifications-sweep",
    { every: 5 * 60_000 },
    { name: "sweep-due-notifications", data: {} },
  );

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
    reservedQueues: [
      QUEUE_NAMES.BILLING_PAYOUTS,
    ],
  });

  const shutdown = async (signal: string) => {
    logJson("info", "worker_shutdown_start", { signal });
    await Promise.allSettled([
      healthWorker.close(),
      holdReaperWorker.close(),
      calendarInboundWorker.close(),
      calendarOutboundWorker.close(),
      calendarReconcileWorker.close(),
      calendarWatchRenewWorker.close(),
      paymentWorker.close(),
      notificationsWorker.close(),
      healthQueue.close(),
      holdReaperQueue.close(),
      calendarInboundQueue.close(),
      calendarOutboundQueue.close(),
      calendarReconcileQueue.close(),
      calendarWatchRenewQueue.close(),
      paymentQueue.close(),
      notificationsQueue.close(),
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
