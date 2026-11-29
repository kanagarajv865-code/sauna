import type { ConnectionOptions, DefaultJobOptions, JobsOptions } from "bullmq";

export const QUEUE_NAMES = {
  HEALTH_PING: "health-ping",
  HOLD_EXPIRY_REAPER: "hold-expiry-reaper",
  CALENDAR_INBOUND: "calendar-inbound",
  CALENDAR_OUTBOUND: "calendar-outbound",
  CALENDAR_RECONCILE: "calendar-reconcile",
  CALENDAR_WATCH_RENEW: "calendar-watch-renew",
  PAYMENT_WEBHOOK_PROCESSOR: "payment-webhook-processor",
  NOTIFICATIONS: "notifications",
  BILLING_PAYOUTS: "billing-payouts",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const DEFAULT_QUEUE_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 2_000,
  },
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 250 },
};

export const SCHEDULER_JOB_OPTS: JobsOptions = {
  attempts: 2,
  backoff: {
    type: "exponential",
    delay: 2_000,
  },
  removeOnComplete: { count: 50 },
  removeOnFail: { count: 100 },
};

/**
 * Parses REDIS_URL into BullMQ/IORedis connection options.
 * Supports local `redis://localhost:6379`, IPv6 `redis://[::1]:6379`, and managed TLS
 * `rediss://...` for zero-code-change switchover to Fly.io / Railway / Redis Cloud EU.
 */
export function parseRedisConnectionOptions(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  const port = url.port ? Number(url.port) : 6379;
  const dbPath = url.pathname.replace(/^\//, "");
  const db = dbPath ? Number(dbPath) : 0;

  const options: ConnectionOptions = {
    host,
    port: Number.isInteger(port) && port > 0 ? port : 6379,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(Number.isInteger(db) && db > 0 ? { db } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };

  return options;
}
