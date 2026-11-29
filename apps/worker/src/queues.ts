import type { ConnectionOptions } from "bullmq";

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

/**
 * Parses REDIS_URL into BullMQ/IORedis connection options.
 * Supports local `redis://localhost:6379` and managed TLS `rediss://...`
 * for zero-code-change switchover to Fly.io / Railway / Redis Cloud EU.
 */
export function parseRedisConnectionOptions(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const port = url.port ? Number(url.port) : 6379;
  const dbPath = url.pathname.replace(/^\//, "");
  const db = dbPath ? Number(dbPath) : 0;

  const options: ConnectionOptions = {
    host: url.hostname,
    port: Number.isFinite(port) ? port : 6379,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(Number.isFinite(db) && db > 0 ? { db } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };

  return options;
}
