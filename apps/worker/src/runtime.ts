import { Queue, QueueEvents, UnrecoverableError, Worker, type ConnectionOptions } from "bullmq";
export { QueueEvents };
import { closeBookingEngineRedis, reapExpiredHolds } from "@privesauna/booking-engine";
import {
  evaluateStaleConnections,
  processCalendarOutboxJob,
  renewExpiringWebhooks,
  sweepPendingCalendarOutbox,
  syncInboundConnection,
  type AdapterFactory,
} from "@privesauna/calendar-sync";
import { checkDatabaseHealth, prisma, type PrismaClient } from "@privesauna/db";
import { createEmailAdapter, sweepDueNotifications } from "@privesauna/notifications";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  reconcileStalePayments,
} from "@privesauna/payments";
import { ApiError, type AppEnv } from "@privesauna/shared";
import {
  DEFAULT_QUEUE_JOB_OPTIONS,
  parseRedisConnectionOptions,
  QUEUE_NAMES,
  SCHEDULER_JOB_OPTS,
} from "./queues";

export type WorkerLogLevel = "info" | "warn" | "error";

export type WorkerLogFn = (
  level: WorkerLogLevel,
  event: string,
  data?: Record<string, unknown>,
) => void;

export function logJson(
  level: WorkerLogLevel,
  event: string,
  data?: Record<string, unknown>,
): void {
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

export interface DrainExpiredHoldsResult {
  expiredHoldCount: number;
  expiredBookingCount: number;
  refreshedSuiteDates: number;
  batches: number;
}

/**
 * Drains expired holds in bounded batches so a spike (> batchLimit holds expiring at once)
 * is cleared within a single reaper tick without holding a giant transaction open.
 */
export async function drainExpiredHolds(options?: {
  client?: PrismaClient;
  now?: Date;
  batchLimit?: number;
  maxBatches?: number;
}): Promise<DrainExpiredHoldsResult> {
  const client = options?.client ?? prisma;
  const now = options?.now ?? new Date();
  const batchLimit = options?.batchLimit ?? 200;
  const maxBatches = options?.maxBatches ?? 10;

  let expiredHoldCount = 0;
  let expiredBookingCount = 0;
  let refreshedSuiteDates = 0;
  let batches = 0;

  for (let i = 0; i < maxBatches; i += 1) {
    const batch = await reapExpiredHolds({ client, now, batchLimit });
    batches += 1;
    expiredHoldCount += batch.expiredHoldCount;
    expiredBookingCount += batch.expiredBookingCount;
    refreshedSuiteDates += batch.refreshedSuiteDates;

    if (batch.expiredHoldCount < batchLimit) {
      break;
    }
  }

  return {
    expiredHoldCount,
    expiredBookingCount,
    refreshedSuiteDates,
    batches,
  };
}

export interface CreateWorkerRuntimeOptions {
  env: AppEnv;
  client?: PrismaClient;
  connection?: ConnectionOptions;
  queuePrefix?: string;
  registerSchedulers?: boolean;
  disconnectClientsOnClose?: boolean;
  calendarAdapterFactory?: AdapterFactory;
  log?: WorkerLogFn;
}

export interface WorkerRuntime {
  queues: {
    healthQueue: Queue;
    holdReaperQueue: Queue;
    calendarInboundQueue: Queue;
    calendarOutboundQueue: Queue;
    calendarReconcileQueue: Queue;
    calendarWatchRenewQueue: Queue;
    paymentQueue: Queue;
    notificationsQueue: Queue;
  };
  workers: {
    healthWorker: Worker;
    holdReaperWorker: Worker;
    calendarInboundWorker: Worker;
    calendarOutboundWorker: Worker;
    calendarReconcileWorker: Worker;
    calendarWatchRenewWorker: Worker;
    paymentWorker: Worker;
    notificationsWorker: Worker;
  };
  close: () => Promise<void>;
}

function attachQueueListeners(queue: Queue, log: WorkerLogFn): void {
  queue.on("error", (error) => {
    log("error", "bullmq_queue_error", {
      queue: queue.name,
      message: error instanceof Error ? error.message : String(error),
    });
  });
}

function attachWorkerListeners(worker: Worker, log: WorkerLogFn): void {
  worker.on("error", (error) => {
    log("error", "bullmq_worker_error", {
      queue: worker.name,
      message: error instanceof Error ? error.message : String(error),
    });
  });

  worker.on("failed", (job, error) => {
    const attemptsMade = job?.attemptsMade ?? 0;
    const maxAttempts = job?.opts?.attempts ?? 1;
    log("error", "bullmq_job_failed", {
      queue: worker.name,
      jobId: job?.id ?? null,
      jobName: job?.name ?? null,
      attemptsMade,
      maxAttempts,
      exhausted: attemptsMade >= maxAttempts,
      message: error instanceof Error ? error.message : String(error),
    });
  });

  worker.on("stalled", (jobId, prev) => {
    log("warn", "bullmq_job_stalled", {
      queue: worker.name,
      jobId,
      previousState: prev,
    });
  });
}

export async function createWorkerRuntime(
  options: CreateWorkerRuntimeOptions,
): Promise<WorkerRuntime> {
  const { env } = options;
  const client = options.client ?? prisma;
  const connection = options.connection ?? parseRedisConnectionOptions(env.REDIS_URL);
  const log = options.log ?? logJson;
  const prefixOpt = options.queuePrefix ? { prefix: options.queuePrefix } : {};
  const adapterFactoryOpt = options.calendarAdapterFactory
    ? { adapterFactory: options.calendarAdapterFactory }
    : {};

  const queueOptions = {
    connection,
    defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
    ...prefixOpt,
  };

  const healthQueue = new Queue(QUEUE_NAMES.HEALTH_PING, queueOptions);
  const holdReaperQueue = new Queue(QUEUE_NAMES.HOLD_EXPIRY_REAPER, queueOptions);
  const calendarInboundQueue = new Queue(QUEUE_NAMES.CALENDAR_INBOUND, queueOptions);
  const calendarOutboundQueue = new Queue(QUEUE_NAMES.CALENDAR_OUTBOUND, queueOptions);
  const calendarReconcileQueue = new Queue(QUEUE_NAMES.CALENDAR_RECONCILE, queueOptions);
  const calendarWatchRenewQueue = new Queue(QUEUE_NAMES.CALENDAR_WATCH_RENEW, queueOptions);
  const paymentQueue = new Queue(QUEUE_NAMES.PAYMENT_WEBHOOK_PROCESSOR, queueOptions);
  const notificationsQueue = new Queue(QUEUE_NAMES.NOTIFICATIONS, queueOptions);

  const allQueues = [
    healthQueue,
    holdReaperQueue,
    calendarInboundQueue,
    calendarOutboundQueue,
    calendarReconcileQueue,
    calendarWatchRenewQueue,
    paymentQueue,
    notificationsQueue,
  ];
  for (const queue of allQueues) {
    attachQueueListeners(queue, log);
  }

  const notificationsWorker = new Worker(
    QUEUE_NAMES.NOTIFICATIONS,
    async (job) => {
      const result = await sweepDueNotifications({
        client,
        adapter: createEmailAdapter(env),
        appUrl: env.NEXT_PUBLIC_APP_URL,
      });
      if (
        result.reminders24hSent > 0 ||
        result.reminders2hSent > 0 ||
        result.reviewInvitesSent > 0 ||
        result.conflictAlertsSent > 0 ||
        result.pendingDelivered > 0
      ) {
        log("info", "notifications_sweep_complete", { jobId: job.id, ...result });
      }
      return result;
    },
    { connection, concurrency: 1, lockDuration: 120_000, ...prefixOpt },
  );

  const paymentWorker = new Worker(
    QUEUE_NAMES.PAYMENT_WEBHOOK_PROCESSOR,
    async (job) => {
      const result = await reconcileStalePayments({
        provider: createPaymentProvider(env),
        storage: createObjectStorageWriter(env),
        client,
        olderThan: new Date(Date.now() - 15 * 60_000),
      });
      log("info", "payment_reconcile_tick_complete", { jobId: job.id, ...result });
      return result;
    },
    { connection, concurrency: 1, lockDuration: 120_000, ...prefixOpt },
  );

  const healthWorker = new Worker(
    QUEUE_NAMES.HEALTH_PING,
    async (job) => {
      const db = await checkDatabaseHealth(client);
      log("info", "health_ping_processed", {
        jobId: job.id,
        dbConnected: db.connected,
        extensions: db.extensions,
      });
      return { ok: db.connected, checkedAt: new Date().toISOString() };
    },
    { connection, concurrency: 2, ...prefixOpt },
  );

  const holdReaperWorker = new Worker(
    QUEUE_NAMES.HOLD_EXPIRY_REAPER,
    async (job) => {
      const result = await drainExpiredHolds({ client });
      log("info", "hold_reaper_tick_complete", {
        jobId: job.id,
        expiredHoldCount: result.expiredHoldCount,
        expiredBookingCount: result.expiredBookingCount,
        refreshedSuiteDates: result.refreshedSuiteDates,
        batches: result.batches,
      });
      return result;
    },
    { connection, concurrency: 1, lockDuration: 60_000, ...prefixOpt },
  );

  const calendarInboundWorker = new Worker(
    QUEUE_NAMES.CALENDAR_INBOUND,
    async (job) => {
      const rawData = (job.data ?? {}) as {
        connectionId?: unknown;
        forceFullReconcile?: unknown;
      };
      if (typeof rawData.connectionId !== "string" || rawData.connectionId.trim().length === 0) {
        throw new UnrecoverableError("Missing connectionId in calendar-inbound job payload.");
      }

      const connectionId = rawData.connectionId.trim();
      const forceFullReconcile =
        typeof rawData.forceFullReconcile === "boolean"
          ? rawData.forceFullReconcile
          : undefined;

      try {
        const summary = await syncInboundConnection({
          connectionId,
          ...(forceFullReconcile !== undefined ? { forceFullReconcile } : {}),
          ...adapterFactoryOpt,
          client,
        });
        log(
          summary.conflictsDetected > 0 || summary.status === "FAILED" ? "warn" : "info",
          "calendar_inbound_sync_complete",
          { jobId: job.id, ...summary },
        );
        if (summary.conflictsDetected > 0) {
          await notificationsQueue
            .add(
              "sweep-conflict-alerts",
              { source: "calendar-inbound", connectionId },
              {
                jobId: `conflict-alert-sweep-${connectionId}-${Math.floor(Date.now() / 30_000)}`,
                removeOnComplete: { count: 50 },
                removeOnFail: { count: 100 },
              },
            )
            .catch(() => null);
        }
        return summary;
      } catch (error) {
        if (error instanceof ApiError && error.statusCode === 404) {
          log("warn", "calendar_inbound_connection_missing", {
            jobId: job.id,
            connectionId,
          });
          return {
            skipped: true,
            reason: "CONNECTION_NOT_FOUND",
            connectionId,
          };
        }
        throw error;
      }
    },
    { connection, concurrency: 5, lockDuration: 120_000, ...prefixOpt },
  );

  const calendarOutboundWorker = new Worker(
    QUEUE_NAMES.CALENDAR_OUTBOUND,
    async (job) => {
      const data = (job.data ?? {}) as { outboxJobId?: unknown };
      if (typeof data.outboxJobId === "string" && data.outboxJobId.trim().length > 0) {
        const outboxJobId = data.outboxJobId.trim();
        try {
          const result = await processCalendarOutboxJob({
            jobId: outboxJobId,
            ...adapterFactoryOpt,
            client,
          });
          log(
            result.status === "DEAD_LETTER" ? "error" : "info",
            "calendar_outbound_job_processed",
            { queueJobId: job.id, ...result },
          );
          return result;
        } catch (error) {
          if (error instanceof ApiError && error.statusCode === 404) {
            log("warn", "calendar_outbound_job_missing", {
              queueJobId: job.id,
              outboxJobId,
            });
            return {
              skipped: true,
              reason: "OUTBOX_JOB_NOT_FOUND",
              jobId: outboxJobId,
            };
          }
          throw error;
        }
      }

      const sweep = await sweepPendingCalendarOutbox({
        ...adapterFactoryOpt,
        client,
      });
      if (sweep.processedCount > 0 || sweep.reclaimedCount > 0) {
        log("info", "calendar_outbox_sweep_complete", {
          jobId: job.id,
          ...sweep,
        });
      }
      return sweep;
    },
    { connection, concurrency: 4, lockDuration: 120_000, ...prefixOpt },
  );

  const calendarReconcileWorker = new Worker(
    QUEUE_NAMES.CALENDAR_RECONCILE,
    async (job) => {
      const mode = (job.data as { mode?: "all" | "ical" } | undefined)?.mode ?? "all";
      const stale = await evaluateStaleConnections({ client });
      const activeConnections = await client.calendarConnection.findMany({
        where: {
          healthStatus: { in: ["HEALTHY", "DEGRADED", "STALE"] },
          ...(mode === "ical" ? { provider: "ICAL" } : {}),
        },
        select: { id: true },
      });

      const minuteBucket = Math.floor(Date.now() / 60_000);
      let enqueuedConnections = 0;
      let enqueueFailedCount = 0;

      for (const conn of activeConnections) {
        try {
          await calendarInboundQueue.add(
            "reconcile-connection",
            { connectionId: conn.id },
            {
              jobId: `cal-inbound-${conn.id}-${minuteBucket}`,
              attempts: 3,
              backoff: { type: "exponential", delay: 2_000 },
              removeOnComplete: { count: 50 },
              removeOnFail: { count: 100 },
            },
          );
          enqueuedConnections += 1;
        } catch (error) {
          enqueueFailedCount += 1;
          log("error", "calendar_reconcile_enqueue_failed", {
            jobId: job.id,
            connectionId: conn.id,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }

      log("info", "calendar_reconcile_enqueued", {
        jobId: job.id,
        mode,
        markedStaleCount: stale.markedStaleCount,
        enqueuedConnections,
        enqueueFailedCount,
      });

      return {
        mode,
        markedStaleCount: stale.markedStaleCount,
        enqueuedConnections,
        enqueueFailedCount,
      };
    },
    { connection, concurrency: 1, lockDuration: 120_000, ...prefixOpt },
  );

  const calendarWatchRenewWorker = new Worker(
    QUEUE_NAMES.CALENDAR_WATCH_RENEW,
    async (job) => {
      const result = await renewExpiringWebhooks({
        ...adapterFactoryOpt,
        client,
      });
      log("info", "calendar_watch_renew_complete", {
        jobId: job.id,
        ...result,
      });
      return result;
    },
    { connection, concurrency: 1, lockDuration: 120_000, ...prefixOpt },
  );

  const allWorkers = [
    healthWorker,
    holdReaperWorker,
    calendarInboundWorker,
    calendarOutboundWorker,
    calendarReconcileWorker,
    calendarWatchRenewWorker,
    paymentWorker,
    notificationsWorker,
  ];
  for (const worker of allWorkers) {
    attachWorkerListeners(worker, log);
  }

  if (options.registerSchedulers !== false) {
    await healthQueue.upsertJobScheduler(
      "foundation-heartbeat",
      { every: 60_000 },
      { name: "heartbeat", data: { source: "scheduler-shell" }, opts: SCHEDULER_JOB_OPTS },
    );

    await holdReaperQueue.upsertJobScheduler(
      "hold-expiry-reaper-schedule",
      { every: 60_000 },
      { name: "reap-expired-holds", data: { source: "booking-engine" }, opts: SCHEDULER_JOB_OPTS },
    );

    if (env.PAYMENTS_PROVIDER === "mollie") {
      await paymentQueue.upsertJobScheduler(
        "payment-stale-reconcile",
        { every: 5 * 60_000 },
        { name: "reconcile-stale-payments", data: {}, opts: SCHEDULER_JOB_OPTS },
      );
    } else {
      await paymentQueue.removeJobScheduler("payment-stale-reconcile").catch(() => undefined);
    }

    // Outbox sweeper ensures guaranteed outbound propagation even if API couldn't reach Redis
    await calendarOutboundQueue.upsertJobScheduler(
      "calendar-outbox-sweeper",
      { every: 30_000 },
      { name: "sweep-outbox", data: {}, opts: SCHEDULER_JOB_OPTS },
    );

    // Poll iCal feeds every 5 minutes (with natural execution jitter)
    await calendarReconcileQueue.upsertJobScheduler(
      "calendar-ical-poll",
      { every: 5 * 60_000 },
      { name: "poll-ical", data: { mode: "ical" }, opts: SCHEDULER_JOB_OPTS },
    );

    // Full periodic delta reconciliation + staleness enforcement every 15 minutes
    await calendarReconcileQueue.upsertJobScheduler(
      "calendar-periodic-reconcile",
      { every: 15 * 60_000 },
      { name: "reconcile-all", data: { mode: "all" }, opts: SCHEDULER_JOB_OPTS },
    );

    // Renew Google (<48h) and Microsoft (<36h) push subscriptions every 12 hours
    await calendarWatchRenewQueue.upsertJobScheduler(
      "calendar-watch-renewal",
      { every: 12 * 60 * 60_000 },
      { name: "renew-watches", data: {}, opts: SCHEDULER_JOB_OPTS },
    );

    // Sweep booking reminders (24h & 2h), review invites, and queued emails every 5 minutes
    await notificationsQueue.upsertJobScheduler(
      "notifications-sweep",
      { every: 5 * 60_000 },
      { name: "sweep-due-notifications", data: {}, opts: SCHEDULER_JOB_OPTS },
    );
  }

  let closePromise: Promise<void> | null = null;

  const close = () => {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      // Drain and close all workers BEFORE closing queues and database clients so
      // in-flight jobs finish their queries cleanly without disconnect errors.
      await Promise.allSettled(allWorkers.map((worker) => worker.close()));
      await Promise.allSettled(allQueues.map((queue) => queue.close()));
      if (options.disconnectClientsOnClose !== false) {
        await closeBookingEngineRedis().catch(() => undefined);
        await client.$disconnect().catch(() => undefined);
      }
    })();
    return closePromise;
  };

  return {
    queues: {
      healthQueue,
      holdReaperQueue,
      calendarInboundQueue,
      calendarOutboundQueue,
      calendarReconcileQueue,
      calendarWatchRenewQueue,
      paymentQueue,
      notificationsQueue,
    },
    workers: {
      healthWorker,
      holdReaperWorker,
      calendarInboundWorker,
      calendarOutboundWorker,
      calendarReconcileWorker,
      calendarWatchRenewWorker,
      paymentWorker,
      notificationsWorker,
    },
    close,
  };
}
