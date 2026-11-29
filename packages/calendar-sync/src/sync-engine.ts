import {
  acquireSuiteAdvisoryLock,
  expireStaleHoldsForSuite,
  insertActiveAllocation,
  recomputeSuiteDailyAvailability,
} from "@privesauna/booking-engine";
import {
  prisma,
  type CalendarConnection,
  type CalendarHealthStatus,
  type Prisma,
  type PrismaClient,
} from "@privesauna/db";
import {
  ApiError,
  computeOccupiedInterval,
  localDateStringToDbDate,
  parseEnv,
  utcToLocalDateString,
  type AppEnv,
} from "@privesauna/shared";
import { GoogleCalendarAdapter } from "./adapters/google";
import { IcalCalendarAdapter } from "./adapters/ical";
import { MicrosoftGraphAdapter } from "./adapters/microsoft";
import { StubCalendarAdapter } from "./adapters/stub";
import {
  collectAffectedLocalDates,
  planExternalBusyAllocations,
  type ExternalBusyCandidate,
  type FixedAllocationRange,
} from "./conflict-matrix";
import { decryptSecret, encryptSecret } from "./crypto";
import {
  CalendarProviderError,
  type CalendarProviderAdapter,
  type CalendarProviderType,
  type DecryptedCalendarConnection,
  type InboundSyncResult,
  type NormalizedExternalEvent,
} from "./types";

const CONSECUTIVE_FAILURES_FOR_STALE = 3;

export type AdapterFactory = (
  provider: CalendarProviderType,
) => CalendarProviderAdapter;

export function createCalendarAdapter(
  provider: CalendarProviderType,
  env: Pick<
    AppEnv,
    | "CALENDAR_PROVIDER_MODE"
    | "GOOGLE_CLIENT_ID"
    | "GOOGLE_CLIENT_SECRET"
    | "MICROSOFT_CLIENT_ID"
    | "MICROSOFT_CLIENT_SECRET"
  > = parseEnv(),
): CalendarProviderAdapter {
  if (env.CALENDAR_PROVIDER_MODE === "stub") {
    return new StubCalendarAdapter(provider);
  }
  switch (provider) {
    case "GOOGLE":
      return new GoogleCalendarAdapter({
        ...(env.GOOGLE_CLIENT_ID ? { clientId: env.GOOGLE_CLIENT_ID } : {}),
        ...(env.GOOGLE_CLIENT_SECRET ? { clientSecret: env.GOOGLE_CLIENT_SECRET } : {}),
      });
    case "MICROSOFT":
      return new MicrosoftGraphAdapter({
        ...(env.MICROSOFT_CLIENT_ID ? { clientId: env.MICROSOFT_CLIENT_ID } : {}),
        ...(env.MICROSOFT_CLIENT_SECRET ? { clientSecret: env.MICROSOFT_CLIENT_SECRET } : {}),
      });
    case "ICAL":
      return new IcalCalendarAdapter();
  }
}

export function decryptCalendarConnection(
  row: CalendarConnection,
  timezone: string,
): DecryptedCalendarConnection {
  const aad = `calconn:${row.id}`;
  return {
    id: row.id,
    partnerOrgId: row.partnerOrgId,
    suiteId: row.suiteId,
    provider: row.provider,
    accessMode: row.accessMode,
    externalCalendarId: row.externalCalendarId,
    externalCalendarName: row.externalCalendarName,
    icalUrl: row.icalUrlEnc ? decryptSecret(row.icalUrlEnc, { aad }) : null,
    icalEtag: row.icalEtag,
    icalLastModified: row.icalLastModified,
    accessToken: row.accessTokenEnc ? decryptSecret(row.accessTokenEnc, { aad }) : null,
    refreshToken: row.refreshTokenEnc ? decryptSecret(row.refreshTokenEnc, { aad }) : null,
    tokenExpiresAt: row.tokenExpiresAt,
    syncCursor: row.syncCursor,
    webhookChannelId: row.webhookChannelId,
    webhookResourceId: row.webhookResourceId,
    webhookSecret: row.webhookSecretEnc ? decryptSecret(row.webhookSecretEnc, { aad }) : null,
    webhookExpiresAt: row.webhookExpiresAt,
    applyBuffersToExternal: row.applyBuffersToExternal,
    timezone,
  };
}

export interface InboundSyncSummary {
  connectionId: string;
  suiteId: string;
  status: "SUCCESS" | "PARTIAL" | "FAILED" | "SKIPPED";
  healthStatus: CalendarHealthStatus;
  eventsImported: number;
  eventsUpdated: number;
  eventsDeleted: number;
  holdsPreempted: number;
  conflictsDetected: number;
  echoesSuppressed: number;
  notModified: boolean;
  errorCode: string | null;
  errorMessage: string | null;
}

export function collectAffectedDates(
  startUtc: Date,
  endUtc: Date,
  timezone: string,
  bag: Set<string>,
): void {
  collectAffectedLocalDates(startUtc, endUtc, timezone, bag, startUtc);
}

export async function ensureFreshAccessToken(input: {
  client: PrismaClient;
  connection: DecryptedCalendarConnection;
  adapter: CalendarProviderAdapter;
  now: Date;
  forceRefresh?: boolean;
}): Promise<DecryptedCalendarConnection> {
  const { connection, adapter, now, client, forceRefresh } = input;
  if (!adapter.refreshAccessToken || !connection.refreshToken) {
    return connection;
  }

  const refreshThresholdMs = 5 * 60_000;
  const needsRefresh =
    Boolean(forceRefresh) ||
    !connection.accessToken ||
    (connection.tokenExpiresAt !== null &&
      connection.tokenExpiresAt.getTime() - now.getTime() <= refreshThresholdMs);

  if (!needsRefresh) {
    return connection;
  }

  const refreshed = await adapter.refreshAccessToken(connection.refreshToken);
  const aad = `calconn:${connection.id}`;
  await client.calendarConnection.update({
    where: { id: connection.id },
    data: {
      accessTokenEnc: encryptSecret(refreshed.accessToken, { aad }),
      ...(refreshed.refreshToken
        ? { refreshTokenEnc: encryptSecret(refreshed.refreshToken, { aad }) }
        : {}),
      tokenExpiresAt: refreshed.expiresAt ?? null,
      updatedAt: now,
    },
  });

  return {
    ...connection,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken ?? connection.refreshToken,
    tokenExpiresAt: refreshed.expiresAt ?? null,
  };
}

/**
 * Recomputes `suite_daily_availability` for all existing cached future dates of a suite
 * plus today and any extra affected dates (used on fail-closed transitions, recoveries,
 * and connection disconnects so search results never remain stale).
 */
export async function refreshSuiteCachedDailyAvailability(input: {
  suiteId: string;
  timezone: string;
  extraDates?: ReadonlySet<string> | readonly string[];
  now: Date;
  client: PrismaClient;
}): Promise<void> {
  const todayLocal = utcToLocalDateString(input.now, input.timezone);
  const dates = new Set<string>([todayLocal]);

  if (input.extraDates) {
    for (const d of input.extraDates) {
      dates.add(d);
    }
  }

  const cachedRows = await input.client.suiteDailyAvailability.findMany({
    where: {
      suiteId: input.suiteId,
      localDate: { gte: localDateStringToDbDate(todayLocal) },
    },
    select: { localDate: true },
  });

  for (const row of cachedRows) {
    dates.add(row.localDate.toISOString().slice(0, 10));
  }

  await recomputeSuiteDailyAvailability({
    suiteId: input.suiteId,
    localDates: [...dates],
    now: input.now,
    client: input.client,
  });
}

/**
 * Re-projects all active `EXTERNAL_BUSY` allocations for a suite inside an active
 * transaction (under suite advisory lock), resolving overlaps between external events,
 * manual blocks, and confirmed bookings deterministically via `planExternalBusyAllocations`.
 */
export async function reconcileSuiteExternalBusyAllocations(
  tx: Prisma.TransactionClient,
  input: {
    suiteId: string;
    suiteName: string;
    prepBufferMins: number;
    cleaningBufferMins: number;
    now: Date;
  },
): Promise<{ conflictsDetected: number }> {
  const { suiteId, suiteName, prepBufferMins, cleaningBufferMins, now } = input;
  const horizonStart = new Date(now.getTime() - 24 * 60 * 60_000);

  const activeExtEvents = await tx.externalCalendarEvent.findMany({
    where: {
      suiteId,
      isDeleted: false,
      isBusy: true,
      endUtc: { gte: horizonStart },
    },
    include: {
      connection: {
        select: {
          id: true,
          provider: true,
          applyBuffersToExternal: true,
        },
      },
    },
  });

  const candidates: ExternalBusyCandidate[] = activeExtEvents.map((ev) => {
    const occupied = computeOccupiedInterval({
      guestStartUtc: ev.startUtc,
      guestEndUtc: ev.endUtc,
      prepBufferMins: ev.connection.applyBuffersToExternal ? prepBufferMins : 0,
      cleaningBufferMins: ev.connection.applyBuffersToExternal ? cleaningBufferMins : 0,
    });
    return {
      eventRowId: ev.id,
      connectionId: ev.connectionId,
      externalEventId: ev.externalEventId,
      title: ev.title,
      guestStartUtc: ev.startUtc,
      guestEndUtc: ev.endUtc,
      effectiveStartUtc: occupied.effectiveStartUtc,
      effectiveEndUtc: occupied.effectiveEndUtc,
    };
  });

  const providerByConnectionId = new Map(
    activeExtEvents.map((ev) => [ev.connectionId, ev.connection.provider]),
  );

  // Release all currently active EXTERNAL_BUSY allocations for this suite before re-projecting
  await tx.$executeRaw`
    UPDATE "resource_allocations"
    SET "status" = 'RELEASED'::"AllocationStatus",
        "updated_at" = ${now}
    WHERE "suite_id" = ${suiteId}
      AND "kind" = 'EXTERNAL_BUSY'::"AllocationKind"
      AND "status" = 'ACTIVE'::"AllocationStatus"
  `;

  if (candidates.length === 0) {
    return { conflictsDetected: 0 };
  }

  // Load all active BOOKING and MANUAL_BLOCK allocations overlapping the candidate span
  const fixedRows = await tx.$queryRaw<
    Array<{
      id: string;
      kind: "BOOKING" | "MANUAL_BLOCK";
      booking_id: string | null;
      eff_start: Date;
      eff_end: Date;
    }>
  >`
    SELECT
      "id",
      "kind"::text AS "kind",
      "booking_id",
      lower("occupied_range") AS "eff_start",
      upper("occupied_range") AS "eff_end"
    FROM "resource_allocations"
    WHERE "suite_id" = ${suiteId}
      AND "status" = 'ACTIVE'::"AllocationStatus"
      AND "kind" IN ('BOOKING'::"AllocationKind", 'MANUAL_BLOCK'::"AllocationKind")
  `;

  const fixedAllocations: FixedAllocationRange[] = fixedRows.map((row) => ({
    allocationId: row.id,
    kind: row.kind,
    bookingId: row.booking_id,
    effectiveStartUtc: row.eff_start,
    effectiveEndUtc: row.eff_end,
  }));

  const plan = planExternalBusyAllocations(candidates, fixedAllocations);

  for (const alloc of plan.allocations) {
    const updated = await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'ACTIVE'::"AllocationStatus",
          "guest_start_utc" = ${alloc.guestStartUtc},
          "guest_end_utc" = ${alloc.guestEndUtc},
          "occupied_range" = tstzrange(${alloc.effectiveStartUtc}::timestamptz, ${alloc.effectiveEndUtc}::timestamptz, '[)'),
          "updated_at" = ${now}
      WHERE "external_event_id" = ${alloc.eventRowId}
    `;

    if (updated === 0) {
      await insertActiveAllocation(tx, {
        suiteId,
        kind: "EXTERNAL_BUSY",
        guestStartUtc: alloc.guestStartUtc,
        guestEndUtc: alloc.guestEndUtc,
        effectiveStartUtc: alloc.effectiveStartUtc,
        effectiveEndUtc: alloc.effectiveEndUtc,
        externalEventId: alloc.eventRowId,
        now,
      });
    }
  }

  // Synchronize `hasConflict` flags accurately across all active external events
  for (const ev of activeExtEvents) {
    const shouldHaveConflict = plan.conflictingEventRowIds.has(ev.id);
    if (ev.hasConflict !== shouldHaveConflict) {
      await tx.externalCalendarEvent.update({
        where: { id: ev.id },
        data: { hasConflict: shouldHaveConflict, updatedAt: now },
      });
    }
  }

  // Create OPEN conflict rows for every (externalEventId, bookingId) confirmed-booking overlap
  let conflictsDetected = 0;
  for (const overlap of plan.bookingOverlaps) {
    const provider = providerByConnectionId.get(overlap.connectionId) ?? "EXTERNAL";
    for (const bookingId of overlap.collidingBookingIds) {
      const existingConflict = await tx.bookingConflict.findFirst({
        where: {
          externalEventId: overlap.eventRowId,
          bookingId,
          conflictType: "EXTERNAL_OVERLAP_WITH_CONFIRMED_BOOKING",
          status: "OPEN",
        },
      });

      if (!existingConflict) {
        await tx.bookingConflict.create({
          data: {
            suiteId,
            bookingId,
            externalEventId: overlap.eventRowId,
            connectionId: overlap.connectionId,
            conflictType: "EXTERNAL_OVERLAP_WITH_CONFIRMED_BOOKING",
            severity: "HIGH",
            status: "OPEN",
            summary: `Externe ${provider}-afspraak (${overlap.title ?? "Bezet"}) overlapt met bestaande bevestigde reservering op suite ${suiteName}.`,
            detailsJson: {
              externalEventId: overlap.externalEventId,
              externalStartUtc: overlap.guestStartUtc.toISOString(),
              externalEndUtc: overlap.guestEndUtc.toISOString(),
              effectiveStartUtc: overlap.effectiveStartUtc.toISOString(),
              effectiveEndUtc: overlap.effectiveEndUtc.toISOString(),
              collidingBookingIds: overlap.collidingBookingIds,
            },
            createdAt: now,
            updatedAt: now,
          },
        });
        conflictsDetected += 1;
      }
    }
  }

  return { conflictsDetected };
}

function computeNextFailureHealth(input: {
  error: unknown;
  consecutiveFailures: number;
  lastSyncedAt: Date | null;
  stalenessThresholdMins: number;
  now: Date;
}): {
  healthStatus: CalendarHealthStatus;
  errorCode: string;
  errorMessage: string;
} {
  const { error, consecutiveFailures, lastSyncedAt, stalenessThresholdMins, now } = input;

  if (error instanceof CalendarProviderError) {
    if (error.isAuthOrGoneError) {
      return {
        healthStatus: "DISCONNECTED",
        errorCode: error.code,
        errorMessage: error.message,
      };
    }

    const isStaleByAge =
      lastSyncedAt === null ||
      now.getTime() - lastSyncedAt.getTime() > stalenessThresholdMins * 60_000;

    const healthStatus: CalendarHealthStatus =
      error.code === "SSRF_BLOCKED" ||
      consecutiveFailures >= CONSECUTIVE_FAILURES_FOR_STALE ||
      isStaleByAge
        ? "STALE"
        : "DEGRADED";

    return {
      healthStatus,
      errorCode: error.code,
      errorMessage: error.message,
    };
  }

  if (error instanceof ApiError && error.code === "VAULT_DECRYPT_FAILED") {
    return {
      healthStatus: "DISCONNECTED",
      errorCode: error.code,
      errorMessage: error.message.slice(0, 500),
    };
  }

  const message = error instanceof Error ? error.message : String(error);
  const isStaleByAge =
    lastSyncedAt === null ||
    now.getTime() - lastSyncedAt.getTime() > stalenessThresholdMins * 60_000;

  return {
    healthStatus:
      consecutiveFailures >= CONSECUTIVE_FAILURES_FOR_STALE || isStaleByAge
        ? "STALE"
        : "DEGRADED",
    errorCode: "SYNC_ERROR",
    errorMessage: message.slice(0, 500),
  };
}

/**
 * Executes an inbound sync for one CalendarConnection:
 * - Refreshes OAuth tokens when needed
 * - Handles 410 Gone cursor expiry via automatic `fullReconcile`
 * - Enforces echo-loop suppression & partner external-edit conflict detection
 * - Preempts overlapping unpaid HOLDs before customer payment
 * - Preserves paid CONFIRMED bookings and creates HIGH-severity BookingConflict records on overlap
 * - Updates connection health state machine & CalendarSyncLog telemetry
 */
export async function syncInboundConnection(input: {
  connectionId: string;
  adapter?: CalendarProviderAdapter;
  adapterFactory?: AdapterFactory;
  forceFullReconcile?: boolean;
  now?: Date;
  client?: PrismaClient;
}): Promise<InboundSyncSummary> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const startedAtMs = Date.now();

  const connRow = await client.calendarConnection.findUnique({
    where: { id: input.connectionId },
    include: {
      suite: {
        include: { location: true },
      },
    },
  });

  if (!connRow) {
    throw new ApiError(404, "NOT_FOUND", "Agenda-koppeling niet gevonden.");
  }

  const adapter =
    input.adapter ??
    (input.adapterFactory
      ? input.adapterFactory(connRow.provider)
      : createCalendarAdapter(connRow.provider));

  const timezone = connRow.suite.location.timezone;
  const affectedDates = new Set<string>();
  const wasUnhealthyOrStale =
    connRow.healthStatus !== "HEALTHY" ||
    connRow.lastSyncedAt === null ||
    now.getTime() - connRow.lastSyncedAt.getTime() >
      connRow.suite.externalCalendarStalenessMins * 60_000;

  const pullWithCursor = async (conn: DecryptedCalendarConnection): Promise<InboundSyncResult> => {
    const canIncrementalPull =
      connRow.provider === "ICAL"
        ? Boolean(conn.icalEtag || conn.icalLastModified || connRow.lastSyncedAt)
        : Boolean(conn.syncCursor);

    if (input.forceFullReconcile || !canIncrementalPull) {
      return adapter.fullReconcile(conn, { now });
    }
    try {
      return await adapter.pullChanges(conn, { now });
    } catch (err) {
      if (err instanceof CalendarProviderError && err.isSyncTokenExpired) {
        // 410 Gone / SyncStateNotFound: cursor expired -> automatic full reconcile
        return adapter.fullReconcile({ ...conn, syncCursor: null }, { now });
      }
      throw err;
    }
  };

  let pullResult: InboundSyncResult;
  try {
    let decrypted = decryptCalendarConnection(connRow, timezone);
    decrypted = await ensureFreshAccessToken({
      client,
      connection: decrypted,
      adapter,
      now,
    });

    try {
      pullResult = await pullWithCursor(decrypted);
    } catch (err) {
      // Retry once after force-refreshing the OAuth token if upstream returned 401
      // (e.g. clock skew or early token invalidation while a refresh_token is still valid)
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
        pullResult = await pullWithCursor(decrypted);
      } else {
        throw err;
      }
    }
  } catch (error) {
    const nextFailures = connRow.consecutiveFailures + 1;
    const failureState = computeNextFailureHealth({
      error,
      consecutiveFailures: nextFailures,
      lastSyncedAt: connRow.lastSyncedAt,
      stalenessThresholdMins: connRow.suite.externalCalendarStalenessMins,
      now,
    });

    await client.calendarConnection.update({
      where: { id: connRow.id },
      data: {
        healthStatus: failureState.healthStatus,
        consecutiveFailures: nextFailures,
        lastAttemptedSyncAt: now,
        lastErrorCode: failureState.errorCode,
        lastErrorMessage: failureState.errorMessage,
        updatedAt: now,
      },
    });

    await client.calendarSyncLog.create({
      data: {
        connectionId: connRow.id,
        direction: "INBOUND",
        status: "FAILED",
        durationMs: Math.max(0, Date.now() - startedAtMs),
        errorCode: failureState.errorCode,
        errorMessage: failureState.errorMessage,
        createdAt: now,
      },
    });

    if (failureState.healthStatus === "STALE" || failureState.healthStatus === "DISCONNECTED") {
      // Fail-closed: refresh all cached future daily availability rows immediately
      await refreshSuiteCachedDailyAvailability({
        suiteId: connRow.suiteId,
        timezone,
        now,
        client,
      });
    }

    return {
      connectionId: connRow.id,
      suiteId: connRow.suiteId,
      status: "FAILED",
      healthStatus: failureState.healthStatus,
      eventsImported: 0,
      eventsUpdated: 0,
      eventsDeleted: 0,
      holdsPreempted: 0,
      conflictsDetected: 0,
      echoesSuppressed: 0,
      notModified: false,
      errorCode: failureState.errorCode,
      errorMessage: failureState.errorMessage,
    };
  }

  // Handle 304 Not Modified cleanly (updates lastSyncedAt + HEALTHY)
  if (pullResult.notModified) {
    await client.calendarConnection.update({
      where: { id: connRow.id },
      data: {
        healthStatus: "HEALTHY",
        consecutiveFailures: 0,
        lastAttemptedSyncAt: now,
        lastSyncedAt: now,
        lastErrorCode: null,
        lastErrorMessage: null,
        ...(pullResult.icalEtag !== undefined ? { icalEtag: pullResult.icalEtag } : {}),
        ...(pullResult.icalLastModified !== undefined
          ? { icalLastModified: pullResult.icalLastModified }
          : {}),
        updatedAt: now,
      },
    });

    await client.calendarSyncLog.create({
      data: {
        connectionId: connRow.id,
        direction: "INBOUND",
        status: "SKIPPED",
        durationMs: Math.max(0, Date.now() - startedAtMs),
        createdAt: now,
      },
    });

    if (wasUnhealthyOrStale) {
      await refreshSuiteCachedDailyAvailability({
        suiteId: connRow.suiteId,
        timezone,
        now,
        client,
      });
    }

    return {
      connectionId: connRow.id,
      suiteId: connRow.suiteId,
      status: "SKIPPED",
      healthStatus: "HEALTHY",
      eventsImported: 0,
      eventsUpdated: 0,
      eventsDeleted: 0,
      holdsPreempted: 0,
      conflictsDetected: 0,
      echoesSuppressed: 0,
      notModified: true,
      errorCode: null,
      errorMessage: null,
    };
  }

  let eventsImported = 0;
  let eventsUpdated = 0;
  let eventsDeleted = 0;
  let holdsPreempted = 0;
  let conflictsDetected = 0;
  let echoesSuppressed = 0;

  // Apply all inbound changes atomically under the suite advisory lock
  await client.$transaction(async (tx) => {
    await acquireSuiteAdvisoryLock(tx, connRow.suiteId);
    await expireStaleHoldsForSuite(tx, connRow.suiteId, now);

    // Load outbound event mappings and in-flight outbox jobs for echo detection
    const [outboundMappings, inFlightOutboxJobs] = await Promise.all([
      tx.outboundCalendarEvent.findMany({
        where: { connectionId: connRow.id },
        select: { bookingId: true, externalEventId: true },
      }),
      tx.calendarOutboxJob.findMany({
        where: {
          suiteId: connRow.suiteId,
          status: { in: ["PENDING", "PROCESSING"] },
        },
        select: { bookingId: true, operation: true },
      }),
    ]);

    const externalIdToBookingId = new Map<string, string>();
    for (const m of outboundMappings) {
      if (m.externalEventId) {
        externalIdToBookingId.set(m.externalEventId, m.bookingId);
      }
    }
    const inFlightBookingIds = new Set(inFlightOutboxJobs.map((j) => j.bookingId));

    const seenExternalIds = new Set<string>();
    let externalEventsMutated = false;

    const processEvent = async (ev: NormalizedExternalEvent) => {
      seenExternalIds.add(ev.externalEventId);

      // 1. Echo-loop suppression & external partner edit detection
      const mappedBookingId = externalIdToBookingId.get(ev.externalEventId) ?? null;
      const linkedBookingId = ev.linkedBookingId ?? mappedBookingId;

      if (linkedBookingId) {
        const booking = await tx.booking.findUnique({
          where: { id: linkedBookingId },
        });

        // Cross-suite reschedule echo: our booking moved from this suite to another suite
        // of the same partner organization; suppress instead of importing as EXTERNAL_BUSY.
        if (
          booking &&
          booking.suiteId !== connRow.suiteId &&
          (mappedBookingId !== null || booking.partnerOrgId === connRow.partnerOrgId)
        ) {
          echoesSuppressed += 1;
          return;
        }

        if (booking && booking.suiteId === connRow.suiteId) {
          if (booking.status !== "CONFIRMED") {
            echoesSuppressed += 1;
            return;
          }

          // Suppress transient mismatch while our own outbound CREATE/UPDATE/DELETE is in flight
          if (inFlightBookingIds.has(booking.id)) {
            echoesSuppressed += 1;
            return;
          }

          const timesMatch =
            !ev.isDeleted &&
            ev.isBusy &&
            Math.abs(booking.guestStartUtc.getTime() - ev.startUtc.getTime()) < 60_000 &&
            Math.abs(booking.guestEndUtc.getTime() - ev.endUtc.getTime()) < 60_000;

          if (timesMatch) {
            echoesSuppressed += 1;
            return;
          }

          // Partner manually edited, marked free, or deleted a confirmed EigenSauna booking!
          const existingConflict = await tx.bookingConflict.findFirst({
            where: {
              bookingId: booking.id,
              connectionId: connRow.id,
              conflictType: "PARTNER_EDITED_EXTERNALLY",
              status: "OPEN",
            },
          });

          if (!existingConflict) {
            const summary = ev.isDeleted
              ? `Bevestigde boeking ${booking.bookingNumber} is extern verwijderd in ${connRow.provider}-agenda; klantboeking blijft actief tot controle.`
              : !ev.isBusy
                ? `Bevestigde boeking ${booking.bookingNumber} is extern op 'Beschikbaar' (vrij) gezet in ${connRow.provider}-agenda; klantboeking blijft actief tot controle.`
                : `Bevestigde boeking ${booking.bookingNumber} is extern verplaatst in ${connRow.provider}-agenda; klantboeking blijft ongewijzigd tot controle.`;

            await tx.bookingConflict.create({
              data: {
                suiteId: connRow.suiteId,
                bookingId: booking.id,
                connectionId: connRow.id,
                conflictType: "PARTNER_EDITED_EXTERNALLY",
                severity: "HIGH",
                status: "OPEN",
                summary,
                detailsJson: {
                  externalEventId: ev.externalEventId,
                  externalDeleted: ev.isDeleted,
                  externalIsBusy: ev.isBusy,
                  externalStartUtc: ev.startUtc.toISOString(),
                  externalEndUtc: ev.endUtc.toISOString(),
                  bookingStartUtc: booking.guestStartUtc.toISOString(),
                  bookingEndUtc: booking.guestEndUtc.toISOString(),
                },
                createdAt: now,
                updatedAt: now,
              },
            });
            conflictsDetected += 1;
          }

          echoesSuppressed += 1;
          return;
        }
      }

      const existing = await tx.externalCalendarEvent.findUnique({
        where: {
          connectionId_externalEventId: {
            connectionId: connRow.id,
            externalEventId: ev.externalEventId,
          },
        },
      });

      const prepBufferMins = connRow.applyBuffersToExternal ? connRow.suite.prepBufferMins : 0;
      const cleaningBufferMins = connRow.applyBuffersToExternal
        ? connRow.suite.cleaningBufferMins
        : 0;

      // 2. Deleted or transparent (free) event -> soft-delete and mark for re-projection
      if (ev.isDeleted || !ev.isBusy) {
        if (existing && !existing.isDeleted) {
          const prevOccupied = computeOccupiedInterval({
            guestStartUtc: existing.startUtc,
            guestEndUtc: existing.endUtc,
            prepBufferMins,
            cleaningBufferMins,
          });
          collectAffectedLocalDates(
            prevOccupied.effectiveStartUtc,
            prevOccupied.effectiveEndUtc,
            timezone,
            affectedDates,
            now,
          );
          await tx.externalCalendarEvent.update({
            where: { id: existing.id },
            data: {
              isDeleted: true,
              isBusy: false,
              hasConflict: false,
              etag: ev.etag ?? existing.etag,
              updatedAt: now,
            },
          });
          eventsDeleted += 1;
          externalEventsMutated = true;
        }
        return;
      }

      // 3. Active BUSY external event -> compute occupied interval (respecting applyBuffersToExternal)
      // Skip malformed non-positive intervals so a single bad upstream event
      // cannot violate chk_guest_order and abort the entire sync transaction.
      if (ev.endUtc.getTime() <= ev.startUtc.getTime()) {
        return;
      }

      const occupied = computeOccupiedInterval({
        guestStartUtc: ev.startUtc,
        guestEndUtc: ev.endUtc,
        prepBufferMins,
        cleaningBufferMins,
      });

      collectAffectedLocalDates(
        occupied.effectiveStartUtc,
        occupied.effectiveEndUtc,
        timezone,
        affectedDates,
        now,
      );
      if (existing) {
        const prevOccupied = computeOccupiedInterval({
          guestStartUtc: existing.startUtc,
          guestEndUtc: existing.endUtc,
          prepBufferMins,
          cleaningBufferMins,
        });
        collectAffectedLocalDates(
          prevOccupied.effectiveStartUtc,
          prevOccupied.effectiveEndUtc,
          timezone,
          affectedDates,
          now,
        );
      }

      // Preempt any overlapping ACTIVE unpaid HOLDs so the external calendar block wins before checkout completes
      const preemptedHolds = await tx.$queryRaw<Array<{ hold_id: string | null }>>`
        UPDATE "resource_allocations"
        SET "status" = 'EXPIRED'::"AllocationStatus",
            "updated_at" = ${now}
        WHERE "suite_id" = ${connRow.suiteId}
          AND "kind" = 'HOLD'::"AllocationKind"
          AND "status" = 'ACTIVE'::"AllocationStatus"
          AND "occupied_range" && tstzrange(${occupied.effectiveStartUtc}::timestamptz, ${occupied.effectiveEndUtc}::timestamptz, '[)')
        RETURNING "hold_id"
      `;

      const preemptedHoldIds = preemptedHolds
        .map((r) => r.hold_id)
        .filter((id): id is string => id !== null);

      if (preemptedHoldIds.length > 0) {
        holdsPreempted += preemptedHoldIds.length;
        await tx.bookingHold.updateMany({
          where: { id: { in: preemptedHoldIds }, status: "ACTIVE" },
          data: {
            status: "EXPIRED",
            releaseReason: "PREEMPTED_BY_EXTERNAL_CALENDAR",
            updatedAt: now,
          },
        });
        const bookingsToExpire = await tx.booking.findMany({
          where: { holdId: { in: preemptedHoldIds }, status: "PENDING_PAYMENT" },
          select: { id: true },
        });
        if (bookingsToExpire.length > 0) {
          const bookingIds = bookingsToExpire.map((b) => b.id);
          await tx.booking.updateMany({
            where: { id: { in: bookingIds }, status: "PENDING_PAYMENT" },
            data: { status: "EXPIRED", updatedAt: now },
          });
          await tx.bookingStatusHistory.createMany({
            data: bookingIds.map((bookingId) => ({
              bookingId,
              fromStatus: "PENDING_PAYMENT",
              toStatus: "EXPIRED",
              reason: "PREEMPTED_BY_EXTERNAL_CALENDAR",
              createdAt: now,
            })),
          });
        }
      }

      const rawJson = ev.rawPayload ? (ev.rawPayload as Prisma.InputJsonValue) : null;

      if (existing) {
        await tx.externalCalendarEvent.update({
          where: { id: existing.id },
          data: {
            etag: ev.etag ?? null,
            title: ev.title ?? null,
            startUtc: ev.startUtc,
            endUtc: ev.endUtc,
            isBusy: true,
            isDeleted: false,
            linkedBookingId: null,
            ...(rawJson !== null ? { rawPayloadJson: rawJson } : {}),
            updatedAt: now,
          },
        });
        eventsUpdated += 1;
      } else {
        await tx.externalCalendarEvent.create({
          data: {
            connectionId: connRow.id,
            suiteId: connRow.suiteId,
            externalEventId: ev.externalEventId,
            etag: ev.etag ?? null,
            title: ev.title ?? null,
            startUtc: ev.startUtc,
            endUtc: ev.endUtc,
            isBusy: true,
            isDeleted: false,
            hasConflict: false,
            ...(rawJson !== null ? { rawPayloadJson: rawJson } : {}),
            createdAt: now,
            updatedAt: now,
          },
        });
        eventsImported += 1;
      }
      externalEventsMutated = true;
    };

    for (const ev of pullResult.events) {
      await processEvent(ev);
    }

    // For full snapshots (iCal polls or fullReconcile), any previously stored active external event
    // within the reconcile window that disappeared from the feed is now deleted.
    if (pullResult.isFullSnapshot) {
      const staleEvents = await tx.externalCalendarEvent.findMany({
        where: {
          connectionId: connRow.id,
          isDeleted: false,
          endUtc: { gte: new Date(now.getTime() - 24 * 60 * 60_000) },
          startUtc: { lte: new Date(now.getTime() + 180 * 24 * 60 * 60_000) },
          externalEventId: { notIn: [...seenExternalIds] },
        },
      });

      const prepBufferMins = connRow.applyBuffersToExternal ? connRow.suite.prepBufferMins : 0;
      const cleaningBufferMins = connRow.applyBuffersToExternal
        ? connRow.suite.cleaningBufferMins
        : 0;

      for (const stale of staleEvents) {
        const prevOccupied = computeOccupiedInterval({
          guestStartUtc: stale.startUtc,
          guestEndUtc: stale.endUtc,
          prepBufferMins,
          cleaningBufferMins,
        });
        collectAffectedLocalDates(
          prevOccupied.effectiveStartUtc,
          prevOccupied.effectiveEndUtc,
          timezone,
          affectedDates,
          now,
        );
        await tx.externalCalendarEvent.update({
          where: { id: stale.id },
          data: { isDeleted: true, isBusy: false, hasConflict: false, updatedAt: now },
        });
        eventsDeleted += 1;
        externalEventsMutated = true;
      }
    }

    // Deterministically re-project all EXTERNAL_BUSY allocations for this suite whenever
    // external events changed (or on full reconcile), preventing GiST drop-outs on overlapping
    // external events / manual blocks and accurately reporting every confirmed booking overlap.
    if (externalEventsMutated || pullResult.isFullSnapshot) {
      const reconciled = await reconcileSuiteExternalBusyAllocations(tx, {
        suiteId: connRow.suiteId,
        suiteName: connRow.suite.name,
        prepBufferMins: connRow.suite.prepBufferMins,
        cleaningBufferMins: connRow.suite.cleaningBufferMins,
        now,
      });
      conflictsDetected += reconciled.conflictsDetected;
    }

    // Avoid regressing syncCursor if a newer concurrent sync already advanced it.
    const latestConn =
      typeof tx.calendarConnection.findUnique === "function"
        ? await tx.calendarConnection.findUnique({
            where: { id: connRow.id },
            select: { syncCursor: true },
          })
        : null;
    const canUpdateCursor =
      pullResult.nextCursor !== undefined &&
      (pullResult.isFullSnapshot ||
        latestConn === null ||
        latestConn.syncCursor === connRow.syncCursor);

    await tx.calendarConnection.update({
      where: { id: connRow.id },
      data: {
        healthStatus: "HEALTHY",
        consecutiveFailures: 0,
        lastAttemptedSyncAt: now,
        lastSyncedAt: now,
        lastErrorCode: null,
        lastErrorMessage: null,
        ...(canUpdateCursor ? { syncCursor: pullResult.nextCursor } : {}),
        ...(pullResult.icalEtag !== undefined ? { icalEtag: pullResult.icalEtag } : {}),
        ...(pullResult.icalLastModified !== undefined
          ? { icalLastModified: pullResult.icalLastModified }
          : {}),
        updatedAt: now,
      },
    });

    await tx.calendarSyncLog.create({
      data: {
        connectionId: connRow.id,
        direction: "INBOUND",
        status: conflictsDetected > 0 ? "PARTIAL" : "SUCCESS",
        eventsImported,
        eventsUpdated,
        eventsDeleted,
        conflictsDetected,
        durationMs: Math.max(0, Date.now() - startedAtMs),
        createdAt: now,
      },
    });
  });

  if (wasUnhealthyOrStale) {
    await refreshSuiteCachedDailyAvailability({
      suiteId: connRow.suiteId,
      timezone,
      extraDates: affectedDates,
      now,
      client,
    });
  } else if (affectedDates.size > 0) {
    await recomputeSuiteDailyAvailability({
      suiteId: connRow.suiteId,
      localDates: [...affectedDates],
      now,
      client,
    });
  }

  return {
    connectionId: connRow.id,
    suiteId: connRow.suiteId,
    status: conflictsDetected > 0 ? "PARTIAL" : "SUCCESS",
    healthStatus: "HEALTHY",
    eventsImported,
    eventsUpdated,
    eventsDeleted,
    holdsPreempted,
    conflictsDetected,
    echoesSuppressed,
    notModified: false,
    errorCode: null,
    errorMessage: null,
  };
}

/**
 * Marks any HEALTHY/DEGRADED calendar connections whose `lastSyncedAt` has exceeded
 * their suite's `externalCalendarStalenessMins` threshold as `STALE` (fail-closed).
 */
export async function evaluateStaleConnections(options?: {
  now?: Date;
  client?: PrismaClient;
}): Promise<{ markedStaleCount: number; connectionIds: string[] }> {
  const client = options?.client ?? prisma;
  const now = options?.now ?? new Date();

  const connections = await client.calendarConnection.findMany({
    where: {
      healthStatus: { in: ["HEALTHY", "DEGRADED"] },
    },
    include: {
      suite: {
        include: { location: true },
      },
    },
  });

  const staleIds: string[] = [];
  const suitesToRefresh = new Map<string, string>();

  for (const conn of connections) {
    const thresholdMs = conn.suite.externalCalendarStalenessMins * 60_000;
    const referenceTime = conn.lastSyncedAt ?? conn.createdAt;
    if (now.getTime() - referenceTime.getTime() > thresholdMs) {
      await client.calendarConnection.update({
        where: { id: conn.id },
        data: {
          healthStatus: "STALE",
          lastErrorCode: "STALENESS_THRESHOLD_EXCEEDED",
          lastErrorMessage: `Laatste succesvolle synchronisatie is ouder dan ${conn.suite.externalCalendarStalenessMins} minuten.`,
          updatedAt: now,
        },
      });
      staleIds.push(conn.id);
      suitesToRefresh.set(conn.suiteId, conn.suite.location.timezone);
    }
  }

  for (const [suiteId, timezone] of suitesToRefresh) {
    await refreshSuiteCachedDailyAvailability({
      suiteId,
      timezone,
      now,
      client,
    });
  }

  return {
    markedStaleCount: staleIds.length,
    connectionIds: staleIds,
  };
}

/**
 * Renews Google Calendar watch channels expiring within 48h and Microsoft Graph
 * webhook subscriptions expiring within 36h (since MS Graph caps TTL at ~4,230 mins).
 */
export async function renewExpiringWebhooks(options?: {
  adapterFactory?: AdapterFactory;
  webhookBaseUrl?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<{ renewedCount: number; failedCount: number }> {
  const client = options?.client ?? prisma;
  const now = options?.now ?? new Date();
  const env = parseEnv();
  const baseUrl = (options?.webhookBaseUrl ?? env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "");
  const adapterFactory =
    options?.adapterFactory ?? ((provider) => createCalendarAdapter(provider, env));

  const googleThreshold = new Date(now.getTime() + 48 * 60 * 60_000);
  const msThreshold = new Date(now.getTime() + 36 * 60 * 60_000);

  const candidates = await client.calendarConnection.findMany({
    where: {
      provider: { in: ["GOOGLE", "MICROSOFT"] },
      healthStatus: { in: ["HEALTHY", "DEGRADED"] },
      OR: [
        { provider: "GOOGLE", webhookExpiresAt: { lte: googleThreshold } },
        { provider: "MICROSOFT", webhookExpiresAt: { lte: msThreshold } },
        { webhookExpiresAt: null },
      ],
    },
    include: { suite: { include: { location: true } } },
  });

  let renewedCount = 0;
  let failedCount = 0;

  for (const conn of candidates) {
    const startedAtMs = Date.now();
    const adapter = adapterFactory(conn.provider);
    if (!adapter.renewWebhook) continue;

    const webhookUrl =
      conn.provider === "GOOGLE"
        ? `${baseUrl}/api/v1/webhooks/calendars/google`
        : `${baseUrl}/api/v1/webhooks/calendars/microsoft`;

    try {
      let decrypted = decryptCalendarConnection(conn, conn.suite.location.timezone);
      decrypted = await ensureFreshAccessToken({ client, connection: decrypted, adapter, now });
      const state = await adapter.renewWebhook(decrypted, webhookUrl, { now });
      const aad = `calconn:${conn.id}`;

      await client.calendarConnection.update({
        where: { id: conn.id },
        data: {
          webhookChannelId: state.channelId,
          webhookResourceId: state.resourceId ?? null,
          webhookSecretEnc: encryptSecret(state.secret, { aad }),
          webhookExpiresAt: state.expiresAt,
          updatedAt: now,
        },
      });

      await client.calendarSyncLog.create({
        data: {
          connectionId: conn.id,
          direction: "WATCH_RENEW",
          status: "SUCCESS",
          durationMs: Math.max(0, Date.now() - startedAtMs),
          createdAt: now,
        },
      });

      renewedCount += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const errorCode =
        error instanceof CalendarProviderError
          ? error.code
          : error instanceof ApiError && error.code === "VAULT_DECRYPT_FAILED"
            ? error.code
            : "WATCH_RENEW_FAILED";

      const isAuthFailure =
        (error instanceof CalendarProviderError && error.isAuthOrGoneError) ||
        (error instanceof ApiError && error.code === "VAULT_DECRYPT_FAILED");

      if (isAuthFailure) {
        await client.calendarConnection.update({
          where: { id: conn.id },
          data: {
            healthStatus: "DISCONNECTED",
            lastErrorCode: errorCode,
            lastErrorMessage: message.slice(0, 500),
            updatedAt: now,
          },
        });
        await refreshSuiteCachedDailyAvailability({
          client,
          suiteId: conn.suiteId,
          timezone: conn.suite.location.timezone,
          now,
        });
      }

      await client.calendarSyncLog.create({
        data: {
          connectionId: conn.id,
          direction: "WATCH_RENEW",
          status: "FAILED",
          durationMs: Math.max(0, Date.now() - startedAtMs),
          errorCode,
          errorMessage: message.slice(0, 500),
          createdAt: now,
        },
      });
      failedCount += 1;
    }
  }

  return { renewedCount, failedCount };
}
