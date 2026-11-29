import crypto from "node:crypto";
import { prisma, type PrismaClient } from "@privesauna/db";
import { ApiError, parseEnv } from "@privesauna/shared";
import {
  createCalendarAdapter,
  decryptCalendarConnection,
  ensureFreshAccessToken,
  refreshSuiteCachedDailyAvailability,
  type AdapterFactory,
} from "./sync-engine";
import {
  CalendarProviderError,
  type DecryptedCalendarConnection,
  type OutboundBookingPayload,
} from "./types";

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

export const DEFAULT_STALE_OUTBOX_PROCESSING_MS = 5 * 60_000;

const INACTIVE_BOOKING_STATUSES = new Set([
  "CANCELLED_BY_CUSTOMER",
  "CANCELLED_BY_PARTNER",
  "CANCELLED_BY_ADMIN",
  "EXPIRED",
  "REFUNDED",
]);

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
  status: "COMPLETED" | "PENDING" | "DEAD_LETTER" | "PROCESSING";
  syncedConnections: number;
  failedConnections: number;
  lastError: string | null;
}

/**
 * Processes a single CalendarOutboxJob (CREATE / UPDATE / DELETE) across all
 * READ_WRITE calendar connections attached to the job's suite.
 * Atomically claims `PENDING` jobs so concurrent workers cannot double-push,
 * refreshes expired OAuth access tokens before outbound API calls, and never
 * throws on transient upstream provider failures — scheduling exponential retry
 * up to `maxAttempts` (8), then moving to `DEAD_LETTER` for Admin Monitor replay.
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

  if (job.status === "DEAD_LETTER") {
    return {
      jobId: job.id,
      status: "DEAD_LETTER",
      syncedConnections: 0,
      failedConnections: 0,
      lastError: job.lastError,
    };
  }

  // Atomically claim the job only if it is still PENDING so concurrent workers cannot double-execute.
  const claimed = await client.calendarOutboxJob.updateMany({
    where: { id: job.id, status: "PENDING" },
    data: {
      status: "PROCESSING",
      attempts: { increment: 1 },
      updatedAt: now,
    },
  });

  if (claimed.count === 0) {
    const current = await client.calendarOutboxJob.findUnique({
      where: { id: job.id },
      select: { status: true, lastError: true },
    });
    return {
      jobId: job.id,
      status: current?.status ?? "PROCESSING",
      syncedConnections: 0,
      failedConnections: 0,
      lastError: current?.lastError ?? null,
    };
  }

  const nextAttempts = job.attempts + 1;

  try {
    const booking = job.booking;

    // Never push stale CREATE/UPDATE jobs for bookings that were already cancelled, expired,
    // or rescheduled onto a different suite (prevents ghost events when CREATE retries after DELETE).
    if (
      (job.operation === "CREATE" || job.operation === "UPDATE") &&
      (INACTIVE_BOOKING_STATUSES.has(booking.status) || booking.suiteId !== job.suiteId)
    ) {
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
    const timezone = booking.suite.location.timezone;

    let syncedConnections = 0;
    let failedConnections = 0;
    let lastError: string | null = null;
    let disconnectedAny = false;

    for (const conn of connections) {
      const startedAtMs = Date.now();
      const existingOutbound = await client.outboundCalendarEvent.findUnique({
        where: {
          connectionId_bookingId: {
            connectionId: conn.id,
            bookingId: booking.id,
          },
        },
      });

      try {
        const adapter = adapterFactory(conn.provider);
        let decrypted: DecryptedCalendarConnection = decryptCalendarConnection(conn, timezone);

        const executeWithTokenRetry = async <T>(
          fn: (freshConn: DecryptedCalendarConnection) => Promise<T>,
        ): Promise<T> => {
          decrypted = await ensureFreshAccessToken({
            client,
            connection: decrypted,
            adapter,
            now,
          });
          try {
            return await fn(decrypted);
          } catch (err) {
            if (
              err instanceof CalendarProviderError &&
              err.httpStatus === 401 &&
              decrypted.refreshToken &&
              adapter.refreshAccessToken
            ) {
              decrypted = await ensureFreshAccessToken({
                client,
                connection: decrypted,
                adapter,
                now,
                forceRefresh: true,
              });
              return fn(decrypted);
            }
            throw err;
          }
        };

        const upsertSyncedOutbound = async (res: {
          externalEventId: string;
          etag?: string | null;
        }) => {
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
        };

        if (job.operation === "DELETE") {
          if (existingOutbound?.externalEventId && existingOutbound.status !== "DELETED") {
            if (adapter.deleteEvent) {
              await executeWithTokenRetry((fresh) =>
                adapter.deleteEvent!(fresh, existingOutbound.externalEventId!),
              );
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
            if (
              (existingOutbound.lastSyncedHash !== payloadHash ||
                existingOutbound.status !== "SYNCED") &&
              adapter.updateEvent
            ) {
              try {
                const res = await executeWithTokenRetry((fresh) =>
                  adapter.updateEvent!(fresh, existingOutbound.externalEventId!, outboundPayload),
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
              } catch (err) {
                // If only the individual event was deleted externally (404/410), recreate it
                // instead of disconnecting the entire calendar connection.
                if (
                  err instanceof CalendarProviderError &&
                  err.code === "EVENT_NOT_FOUND" &&
                  adapter.createEvent
                ) {
                  const recreated = await executeWithTokenRetry((fresh) =>
                    adapter.createEvent!(fresh, outboundPayload),
                  );
                  await upsertSyncedOutbound(recreated);
                } else {
                  throw err;
                }
              }
            }
          } else if (adapter.createEvent) {
            const res = await executeWithTokenRetry((fresh) =>
              adapter.createEvent!(fresh, outboundPayload),
            );
            await upsertSyncedOutbound(res);
          }
        } else {
          // CREATE (idempotent: reuse existing externalEventId if not DELETED to prevent duplicates)
          if (existingOutbound?.externalEventId && existingOutbound.status !== "DELETED") {
            if (
              (existingOutbound.lastSyncedHash !== payloadHash ||
                existingOutbound.status !== "SYNCED") &&
              adapter.updateEvent
            ) {
              try {
                const res = await executeWithTokenRetry((fresh) =>
                  adapter.updateEvent!(fresh, existingOutbound.externalEventId!, outboundPayload),
                );
                await client.outboundCalendarEvent.update({
                  where: { id: existingOutbound.id },
                  data: {
                    etag: res.etag ?? existingOutbound.etag,
                    lastSyncedHash: payloadHash,
                    status: "SYNCED",
                    lastError: null,
                    updatedAt: now,
                  },
                });
              } catch (err) {
                if (
                  err instanceof CalendarProviderError &&
                  err.code === "EVENT_NOT_FOUND" &&
                  adapter.createEvent
                ) {
                  const recreated = await executeWithTokenRetry((fresh) =>
                    adapter.createEvent!(fresh, outboundPayload),
                  );
                  await upsertSyncedOutbound(recreated);
                } else {
                  throw err;
                }
              }
            }
          } else if (adapter.createEvent) {
            const res = await executeWithTokenRetry((fresh) =>
              adapter.createEvent!(fresh, outboundPayload),
            );
            await upsertSyncedOutbound(res);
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

        const errorCode =
          error instanceof CalendarProviderError
            ? error.code
            : error instanceof ApiError && error.code === "VAULT_DECRYPT_FAILED"
              ? error.code
              : "OUTBOUND_ERROR";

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
            errorCode,
            errorMessage: lastError,
            createdAt: now,
          },
        });

        const shouldDisconnect =
          (error instanceof CalendarProviderError && error.isAuthOrGoneError) ||
          (error instanceof ApiError && error.code === "VAULT_DECRYPT_FAILED");

        if (shouldDisconnect) {
          await client.calendarConnection.update({
            where: { id: conn.id },
            data: {
              healthStatus: "DISCONNECTED",
              lastErrorCode: errorCode,
              lastErrorMessage: lastError,
              updatedAt: now,
            },
          });
          disconnectedAny = true;
        }
      }
    }

    if (disconnectedAny) {
      await refreshSuiteCachedDailyAvailability({
        suiteId: job.suiteId,
        timezone,
        now,
        client,
      });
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
  } catch (unexpectedError) {
    // Safety net: never leave a claimed outbox job stranded in PROCESSING if an unexpected error occurs.
    const msg =
      unexpectedError instanceof Error ? unexpectedError.message : String(unexpectedError);
    const truncated = msg.slice(0, 500);
    const isDeadLetter = nextAttempts >= job.maxAttempts;
    const backoffIdx = Math.min(nextAttempts - 1, OUTBOX_BACKOFF_SECONDS.length - 1);
    const backoffSecs = OUTBOX_BACKOFF_SECONDS[backoffIdx] ?? 7200;
    const nextRetryAt = new Date(now.getTime() + backoffSecs * 1000);

    await client.calendarOutboxJob
      .update({
        where: { id: job.id },
        data: isDeadLetter
          ? { status: "DEAD_LETTER", lastError: truncated, updatedAt: now }
          : { status: "PENDING", nextRetryAt, lastError: truncated, updatedAt: now },
      })
      .catch(() => undefined);

    throw unexpectedError;
  }
}

/**
 * Reclaims stale `PROCESSING` jobs left behind by crashed workers, then sweeps
 * due `PENDING` CalendarOutboxJobs and processes them in FIFO order.
 */
export async function sweepPendingCalendarOutbox(options?: {
  limit?: number;
  staleProcessingMs?: number;
  adapterFactory?: AdapterFactory;
  appBaseUrl?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<{
  processedCount: number;
  completedCount: number;
  retryingCount: number;
  deadLetterCount: number;
  reclaimedCount: number;
}> {
  const client = options?.client ?? prisma;
  const now = options?.now ?? new Date();
  const limit = options?.limit ?? 50;
  const staleProcessingMs = options?.staleProcessingMs ?? DEFAULT_STALE_OUTBOX_PROCESSING_MS;

  let deadLetterCount = 0;
  let reclaimedCount = 0;

  // Recover jobs stranded in PROCESSING longer than staleProcessingMs (e.g. worker crash/OOM).
  const staleCutoff = new Date(now.getTime() - staleProcessingMs);
  const staleProcessingJobs = await client.calendarOutboxJob.findMany({
    where: {
      status: "PROCESSING",
      updatedAt: { lte: staleCutoff },
    },
    orderBy: { updatedAt: "asc" },
    take: limit,
    select: { id: true, attempts: true, maxAttempts: true, lastError: true },
  });

  for (const stale of staleProcessingJobs) {
    if (stale.attempts >= stale.maxAttempts) {
      const moved = await client.calendarOutboxJob.updateMany({
        where: { id: stale.id, status: "PROCESSING", updatedAt: { lte: staleCutoff } },
        data: {
          status: "DEAD_LETTER",
          lastError: stale.lastError ?? "PROCESSING_TIMEOUT_EXCEEDED",
          updatedAt: now,
        },
      });
      if (moved.count > 0) {
        deadLetterCount += 1;
        reclaimedCount += 1;
      }
    } else {
      const reset = await client.calendarOutboxJob.updateMany({
        where: { id: stale.id, status: "PROCESSING", updatedAt: { lte: staleCutoff } },
        data: {
          status: "PENDING",
          nextRetryAt: now,
          lastError: stale.lastError ?? "RECLAIMED_STALE_PROCESSING",
          updatedAt: now,
        },
      });
      if (reset.count > 0) {
        reclaimedCount += 1;
      }
    }
  }

  const dueJobs = await client.calendarOutboxJob.findMany({
    where: {
      status: "PENDING",
      nextRetryAt: { lte: now },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });

  let processedCount = 0;
  let completedCount = 0;
  let retryingCount = 0;

  for (const job of dueJobs) {
    const res = await processCalendarOutboxJob({
      jobId: job.id,
      ...(options?.adapterFactory ? { adapterFactory: options.adapterFactory } : {}),
      ...(options?.appBaseUrl ? { appBaseUrl: options.appBaseUrl } : {}),
      now,
      client,
    });
    if (res.status === "PROCESSING") {
      // Another worker already claimed this job between our SELECT and atomic claim.
      continue;
    }
    processedCount += 1;
    if (res.status === "COMPLETED") completedCount += 1;
    else if (res.status === "DEAD_LETTER") deadLetterCount += 1;
    else retryingCount += 1;
  }

  return {
    processedCount,
    completedCount,
    retryingCount,
    deadLetterCount,
    reclaimedCount,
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
