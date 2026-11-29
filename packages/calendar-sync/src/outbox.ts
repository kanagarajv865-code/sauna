import crypto from "node:crypto";
import { prisma, type PrismaClient } from "@privesauna/db";
import { ApiError, parseEnv } from "@privesauna/shared";
import {
  createCalendarAdapter,
  decryptCalendarConnection,
  type AdapterFactory,
} from "./sync-engine";
import { CalendarProviderError, type OutboundBookingPayload } from "./types";

// Exponential retry backoff schedule (8 attempts: 10s, 30s, 2m, 5m, 15m, 30m, 1h, 2h)
export const OUTBOX_BACKOFF_SECONDS = [
  10,
  30,
  120,
  300,
  900,
  1800,
  3600,
  7200,
] as const;

function computePayloadHash(payload: OutboundBookingPayload): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        bookingId: payload.bookingId,
        start: payload.guestStartUtc.toISOString(),
        end: payload.guestEndUtc.toISOString(),
        guests: payload.guestCount,
        suite: payload.suiteName,
      }),
    )
    .digest("hex");
}

export interface ProcessOutboxJobResult {
  jobId: string;
  status: "COMPLETED" | "PENDING" | "DEAD_LETTER";
  syncedConnections: number;
  failedConnections: number;
  lastError: string | null;
}

/**
 * Processes a single CalendarOutboxJob (CREATE / UPDATE / DELETE) across all
 * READ_WRITE calendar connections attached to the job's suite.
 * Never throws on transient upstream provider failures — schedules exponential retry
 * up to `maxAttempts` (8), then moves to `DEAD_LETTER` for Admin Monitor replay.
 */
export async function processCalendarOutboxJob(input: {
  jobId: string;
  adapterFactory?: AdapterFactory;
  appBaseUrl?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<ProcessOutboxJobResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const env = parseEnv();
  const baseUrl = (input.appBaseUrl ?? env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "");
  const adapterFactory =
    input.adapterFactory ?? ((provider) => createCalendarAdapter(provider, env));

  const job = await client.calendarOutboxJob.findUnique({
    where: { id: input.jobId },
    include: {
      booking: {
        include: {
          suite: { include: { location: true } },
        },
      },
    },
  });

  if (!job) {
    throw new ApiError(404, "NOT_FOUND", "Calendar outbox job niet gevonden.");
  }

  if (job.status === "COMPLETED") {
    return {
      jobId: job.id,
      status: "COMPLETED",
      syncedConnections: 0,
      failedConnections: 0,
      lastError: null,
    };
  }

  const nextAttempts = job.attempts + 1;
  await client.calendarOutboxJob.update({
    where: { id: job.id },
    data: { status: "PROCESSING", attempts: nextAttempts, updatedAt: now },
  });

  // Only push outbound events to READ_WRITE connections (Google / Microsoft), never READ_ONLY iCal
  const connections = await client.calendarConnection.findMany({
    where: {
      suiteId: job.suiteId,
      accessMode: "READ_WRITE",
      healthStatus: { not: "DISCONNECTED" },
    },
  });

  if (connections.length === 0) {
    await client.calendarOutboxJob.update({
      where: { id: job.id },
      data: { status: "COMPLETED", lastError: null, updatedAt: now },
    });
    return {
      jobId: job.id,
      status: "COMPLETED",
      syncedConnections: 0,
      failedConnections: 0,
      lastError: null,
    };
  }

  const booking = job.booking;
  const firstName = booking.customerName.trim().split(/\s+/)[0] ?? "Gast";
  const outboundPayload: OutboundBookingPayload = {
    bookingId: booking.id,
    bookingNumber: booking.bookingNumber,
    suiteName: booking.suite.name,
    locationName: booking.suite.location.name,
    customerFirstName: firstName,
    guestCount: booking.guestCount,
    durationMins: booking.durationMins,
    guestStartUtc: booking.guestStartUtc,
    guestEndUtc: booking.guestEndUtc,
    dashboardUrl: `${baseUrl}/nl/partner?booking=${booking.bookingNumber}`,
    environment: env.NODE_ENV,
  };
  const payloadHash = computePayloadHash(outboundPayload);

  let syncedConnections = 0;
  let failedConnections = 0;
  let lastError: string | null = null;

  for (const conn of connections) {
    const startedAtMs = Date.now();
    const adapter = adapterFactory(conn.provider);
    const decrypted = decryptCalendarConnection(conn, booking.suite.location.timezone);

    const existingOutbound = await client.outboundCalendarEvent.findUnique({
      where: {
        connectionId_bookingId: {
          connectionId: conn.id,
          bookingId: booking.id,
        },
      },
    });

    try {
      if (job.operation === "DELETE") {
        if (existingOutbound?.externalEventId && existingOutbound.status !== "DELETED") {
          if (adapter.deleteEvent) {
            await adapter.deleteEvent(decrypted, existingOutbound.externalEventId);
          }
          await client.outboundCalendarEvent.update({
            where: { id: existingOutbound.id },
            data: {
              status: "DELETED",
              lastError: null,
              updatedAt: now,
            },
          });
        }
      } else if (job.operation === "UPDATE") {
        if (existingOutbound?.externalEventId && existingOutbound.status !== "DELETED") {
          if (existingOutbound.lastSyncedHash !== payloadHash && adapter.updateEvent) {
            const res = await adapter.updateEvent(
              decrypted,
              existingOutbound.externalEventId,
              outboundPayload,
            );
            await client.outboundCalendarEvent.update({
              where: { id: existingOutbound.id },
              data: {
                etag: res.etag ?? existingOutbound.etag,
                lastSyncedHash: payloadHash,
                status: "SYNCED",
                attempts: existingOutbound.attempts + 1,
                lastError: null,
                updatedAt: now,
              },
            });
          }
        } else if (adapter.createEvent) {
          const res = await adapter.createEvent(decrypted, outboundPayload);
          await client.outboundCalendarEvent.upsert({
            where: {
              connectionId_bookingId: {
                connectionId: conn.id,
                bookingId: booking.id,
              },
            },
            create: {
              connectionId: conn.id,
              bookingId: booking.id,
              externalEventId: res.externalEventId,
              etag: res.etag ?? null,
              lastSyncedHash: payloadHash,
              status: "SYNCED",
              attempts: 1,
              createdAt: now,
              updatedAt: now,
            },
            update: {
              externalEventId: res.externalEventId,
              etag: res.etag ?? null,
              lastSyncedHash: payloadHash,
              status: "SYNCED",
              attempts: (existingOutbound?.attempts ?? 0) + 1,
              lastError: null,
              updatedAt: now,
            },
          });
        }
      } else {
        // CREATE (idempotent: if already SYNCED with same externalEventId, skip duplicate push!)
        if (existingOutbound?.externalEventId && existingOutbound.status === "SYNCED") {
          if (existingOutbound.lastSyncedHash !== payloadHash && adapter.updateEvent) {
            const res = await adapter.updateEvent(
              decrypted,
              existingOutbound.externalEventId,
              outboundPayload,
            );
            await client.outboundCalendarEvent.update({
              where: { id: existingOutbound.id },
              data: {
                etag: res.etag ?? existingOutbound.etag,
                lastSyncedHash: payloadHash,
                updatedAt: now,
              },
            });
          }
        } else if (adapter.createEvent) {
          const res = await adapter.createEvent(decrypted, outboundPayload);
          await client.outboundCalendarEvent.upsert({
            where: {
              connectionId_bookingId: {
                connectionId: conn.id,
                bookingId: booking.id,
              },
            },
            create: {
              connectionId: conn.id,
              bookingId: booking.id,
              externalEventId: res.externalEventId,
              etag: res.etag ?? null,
              lastSyncedHash: payloadHash,
              status: "SYNCED",
              attempts: 1,
              createdAt: now,
              updatedAt: now,
            },
            update: {
              externalEventId: res.externalEventId,
              etag: res.etag ?? null,
              lastSyncedHash: payloadHash,
              status: "SYNCED",
              attempts: (existingOutbound?.attempts ?? 0) + 1,
              lastError: null,
              updatedAt: now,
            },
          });
        }
      }

      await client.calendarSyncLog.create({
        data: {
          connectionId: conn.id,
          direction: "OUTBOUND",
          status: "SUCCESS",
          eventsImported: job.operation === "CREATE" ? 1 : 0,
          eventsUpdated: job.operation === "UPDATE" ? 1 : 0,
          eventsDeleted: job.operation === "DELETE" ? 1 : 0,
          durationMs: Math.max(0, Date.now() - startedAtMs),
          createdAt: now,
        },
      });

      syncedConnections += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      lastError = msg.slice(0, 500);
      failedConnections += 1;

      await client.outboundCalendarEvent.upsert({
        where: {
          connectionId_bookingId: {
            connectionId: conn.id,
            bookingId: booking.id,
          },
        },
        create: {
          connectionId: conn.id,
          bookingId: booking.id,
          status: "FAILED",
          attempts: 1,
          lastError,
          createdAt: now,
          updatedAt: now,
        },
        update: {
          status: "FAILED",
          attempts: (existingOutbound?.attempts ?? 0) + 1,
          lastError,
          updatedAt: now,
        },
      });

      await client.calendarSyncLog.create({
        data: {
          connectionId: conn.id,
          direction: "OUTBOUND",
          status: "FAILED",
          durationMs: Math.max(0, Date.now() - startedAtMs),
          errorCode: error instanceof CalendarProviderError ? error.code : "OUTBOUND_ERROR",
          errorMessage: lastError,
          createdAt: now,
        },
      });

      if (error instanceof CalendarProviderError && error.isAuthOrGoneError) {
        await client.calendarConnection.update({
          where: { id: conn.id },
          data: {
            healthStatus: "DISCONNECTED",
            lastErrorCode: error.code,
            lastErrorMessage: lastError,
            updatedAt: now,
          },
        });
      }
    }
  }

  if (failedConnections === 0) {
    await client.calendarOutboxJob.update({
      where: { id: job.id },
      data: { status: "COMPLETED", lastError: null, updatedAt: now },
    });
    return {
      jobId: job.id,
      status: "COMPLETED",
      syncedConnections,
      failedConnections: 0,
      lastError: null,
    };
  }

  if (nextAttempts >= job.maxAttempts) {
    await client.calendarOutboxJob.update({
      where: { id: job.id },
      data: {
        status: "DEAD_LETTER",
        lastError,
        updatedAt: now,
      },
    });
    return {
      jobId: job.id,
      status: "DEAD_LETTER",
      syncedConnections,
      failedConnections,
      lastError,
    };
  }

  const backoffIdx = Math.min(nextAttempts - 1, OUTBOX_BACKOFF_SECONDS.length - 1);
  const backoffSecs = OUTBOX_BACKOFF_SECONDS[backoffIdx] ?? 7200;
  const nextRetryAt = new Date(now.getTime() + backoffSecs * 1000);

  await client.calendarOutboxJob.update({
    where: { id: job.id },
    data: {
      status: "PENDING",
      nextRetryAt,
      lastError,
      updatedAt: now,
    },
  });

  return {
    jobId: job.id,
    status: "PENDING",
    syncedConnections,
    failedConnections,
    lastError,
  };
}

/**
 * Sweeps due `PENDING` CalendarOutboxJobs and processes them in FIFO order.
 */
export async function sweepPendingCalendarOutbox(options?: {
  limit?: number;
  adapterFactory?: AdapterFactory;
  appBaseUrl?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<{
  processedCount: number;
  completedCount: number;
  retryingCount: number;
  deadLetterCount: number;
}> {
  const client = options?.client ?? prisma;
  const now = options?.now ?? new Date();
  const limit = options?.limit ?? 50;

  const dueJobs = await client.calendarOutboxJob.findMany({
    where: {
      status: "PENDING",
      nextRetryAt: { lte: now },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });

  let completedCount = 0;
  let retryingCount = 0;
  let deadLetterCount = 0;

  for (const job of dueJobs) {
    const res = await processCalendarOutboxJob({
      jobId: job.id,
      ...(options?.adapterFactory ? { adapterFactory: options.adapterFactory } : {}),
      ...(options?.appBaseUrl ? { appBaseUrl: options.appBaseUrl } : {}),
      now,
      client,
    });
    if (res.status === "COMPLETED") completedCount += 1;
    else if (res.status === "DEAD_LETTER") deadLetterCount += 1;
    else retryingCount += 1;
  }

  return {
    processedCount: dueJobs.length,
    completedCount,
    retryingCount,
    deadLetterCount,
  };
}

/**
 * Resets a DEAD_LETTER (or stuck) CalendarOutboxJob back to PENDING for immediate Admin replay.
 */
export async function replayDeadLetterOutboxJob(input: {
  jobId: string;
  now?: Date;
  client?: PrismaClient;
}) {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const job = await client.calendarOutboxJob.findUnique({ where: { id: input.jobId } });
  if (!job) {
    throw new ApiError(404, "NOT_FOUND", "Outbox-taak niet gevonden.");
  }

  return client.calendarOutboxJob.update({
    where: { id: job.id },
    data: {
      status: "PENDING",
      attempts: 0,
      nextRetryAt: now,
      lastError: null,
      updatedAt: now,
    },
  });
}
