import crypto from "node:crypto";
import { acquireSuiteAdvisoryLock } from "@privesauna/booking-engine";
import { prisma, type CalendarProvider, type PrismaClient } from "@privesauna/db";
import { ApiError, computeOccupiedInterval } from "@privesauna/shared";
import { collectAffectedLocalDates } from "./conflict-matrix";
import { encryptSecret, generateOpaqueSecret, hashOpaqueToken } from "./crypto";
import { validateExternalCalendarUrl, type DnsLookupFn } from "./ssrf";
import {
  reconcileSuiteExternalBusyAllocations,
  refreshSuiteCachedDailyAvailability,
} from "./sync-engine";
import type { OAuthTokenSet } from "./types";

/**
 * Connects a READ_ONLY iCal (.ics) feed to a suite after strict SSRF validation,
 * encrypting the feed URL at rest in `calendar_connections.ical_url_enc`.
 */
export async function connectIcalCalendar(input: {
  partnerOrgId: string;
  suiteId: string;
  icalUrl: string;
  externalCalendarName?: string | null;
  applyBuffersToExternal?: boolean;
  dnsLookup?: DnsLookupFn;
  now?: Date;
  client?: PrismaClient;
}) {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const suite = await client.suite.findUnique({
    where: { id: input.suiteId },
    include: { location: true },
  });

  if (!suite || suite.location.partnerOrgId !== input.partnerOrgId) {
    throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden voor deze partnerorganisatie.");
  }

  const validated = await validateExternalCalendarUrl(input.icalUrl, {
    ...(input.dnsLookup ? { dnsLookup: input.dnsLookup } : {}),
  });

  const connectionId = `cal_${crypto.randomUUID().replace(/-/g, "")}`;
  const aad = `calconn:${connectionId}`;

  return client.calendarConnection.create({
    data: {
      id: connectionId,
      partnerOrgId: input.partnerOrgId,
      suiteId: suite.id,
      provider: "ICAL",
      accessMode: "READ_ONLY",
      externalCalendarName: input.externalCalendarName?.trim() || `iCal (${validated.hostname})`,
      icalUrlEnc: encryptSecret(validated.normalizedUrl, { aad }),
      applyBuffersToExternal: input.applyBuffersToExternal ?? true,
      healthStatus: "HEALTHY",
      lastSyncedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  });
}

/**
 * Persists a newly authorized Google or Microsoft READ_WRITE OAuth connection
 * with AES-256-GCM encrypted tokens at rest.
 */
export async function connectOAuthCalendar(input: {
  partnerOrgId: string;
  suiteId: string;
  provider: Extract<CalendarProvider, "GOOGLE" | "MICROSOFT">;
  externalCalendarId: string;
  externalCalendarName?: string | null;
  tokens: OAuthTokenSet;
  applyBuffersToExternal?: boolean;
  now?: Date;
  client?: PrismaClient;
}) {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const suite = await client.suite.findUnique({
    where: { id: input.suiteId },
    include: { location: true },
  });

  if (!suite || suite.location.partnerOrgId !== input.partnerOrgId) {
    throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden voor deze partnerorganisatie.");
  }

  // If this exact suite+provider+externalCalendarId is already connected (e.g. reconnecting
  // after DISCONNECTED / AUTH_REVOKED), update it in place so no zombie DISCONNECTED row
  // remains behind to fail-close the suite.
  const existing = await client.calendarConnection.findFirst({
    where: {
      suiteId: suite.id,
      provider: input.provider,
      externalCalendarId: input.externalCalendarId,
    },
  });

  if (existing) {
    const aad = `calconn:${existing.id}`;
    return client.calendarConnection.update({
      where: { id: existing.id },
      data: {
        externalCalendarName:
          input.externalCalendarName?.trim() ||
          existing.externalCalendarName ||
          input.externalCalendarId,
        externalAccountEmail: input.tokens.accountEmail ?? existing.externalAccountEmail,
        accessTokenEnc: encryptSecret(input.tokens.accessToken, { aad }),
        ...(input.tokens.refreshToken
          ? { refreshTokenEnc: encryptSecret(input.tokens.refreshToken, { aad }) }
          : {}),
        tokenExpiresAt: input.tokens.expiresAt ?? null,
        ...(input.applyBuffersToExternal !== undefined
          ? { applyBuffersToExternal: input.applyBuffersToExternal }
          : {}),
        syncCursor: null,
        healthStatus: "HEALTHY",
        consecutiveFailures: 0,
        lastErrorCode: null,
        lastErrorMessage: null,
        updatedAt: now,
      },
    });
  }

  const connectionId = `cal_${crypto.randomUUID().replace(/-/g, "")}`;
  const aad = `calconn:${connectionId}`;

  return client.calendarConnection.create({
    data: {
      id: connectionId,
      partnerOrgId: input.partnerOrgId,
      suiteId: suite.id,
      provider: input.provider,
      accessMode: "READ_WRITE",
      externalCalendarId: input.externalCalendarId,
      externalCalendarName: input.externalCalendarName?.trim() || input.externalCalendarId,
      externalAccountEmail: input.tokens.accountEmail ?? null,
      accessTokenEnc: encryptSecret(input.tokens.accessToken, { aad }),
      refreshTokenEnc: input.tokens.refreshToken
        ? encryptSecret(input.tokens.refreshToken, { aad })
        : null,
      tokenExpiresAt: input.tokens.expiresAt ?? null,
      applyBuffersToExternal: input.applyBuffersToExternal ?? true,
      healthStatus: "HEALTHY",
      lastSyncedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  });
}

/**
 * Updates connection settings (e.g. `applyBuffersToExternal`) and immediately re-projects
 * active `EXTERNAL_BUSY` allocations + daily availability cache when buffer rules change.
 */
export async function updateCalendarConnectionSettings(input: {
  connectionId: string;
  partnerOrgId?: string | null;
  externalCalendarName?: string;
  applyBuffersToExternal?: boolean;
  now?: Date;
  client?: PrismaClient;
}) {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const conn = await client.calendarConnection.findUnique({
    where: { id: input.connectionId },
    include: { suite: { include: { location: true } } },
  });

  if (!conn) {
    throw new ApiError(404, "NOT_FOUND", "Agenda-koppeling niet gevonden.");
  }

  if (input.partnerOrgId && conn.partnerOrgId !== input.partnerOrgId) {
    throw new ApiError(403, "FORBIDDEN", "Deze agenda-koppeling hoort niet bij jouw organisatie.");
  }

  const buffersChanged =
    input.applyBuffersToExternal !== undefined &&
    input.applyBuffersToExternal !== conn.applyBuffersToExternal;

  const affectedDates = new Set<string>();
  const timezone = conn.suite.location.timezone;

  const updated = await client.$transaction(async (tx) => {
    if (buffersChanged) {
      await acquireSuiteAdvisoryLock(tx, conn.suiteId);
    }

    const row = await tx.calendarConnection.update({
      where: { id: conn.id },
      data: {
        ...(input.externalCalendarName !== undefined
          ? { externalCalendarName: input.externalCalendarName }
          : {}),
        ...(input.applyBuffersToExternal !== undefined
          ? { applyBuffersToExternal: input.applyBuffersToExternal }
          : {}),
        updatedAt: now,
      },
    });

    if (buffersChanged) {
      const extEvents = await tx.externalCalendarEvent.findMany({
        where: { connectionId: conn.id, isDeleted: false, isBusy: true },
        select: { startUtc: true, endUtc: true },
      });
      for (const ev of extEvents) {
        const maxOccupied = computeOccupiedInterval({
          guestStartUtc: ev.startUtc,
          guestEndUtc: ev.endUtc,
          prepBufferMins: conn.suite.prepBufferMins,
          cleaningBufferMins: conn.suite.cleaningBufferMins,
        });
        collectAffectedLocalDates(
          maxOccupied.effectiveStartUtc,
          maxOccupied.effectiveEndUtc,
          timezone,
          affectedDates,
          now,
        );
      }

      await reconcileSuiteExternalBusyAllocations(tx, {
        suiteId: conn.suiteId,
        suiteName: conn.suite.name,
        prepBufferMins: conn.suite.prepBufferMins,
        cleaningBufferMins: conn.suite.cleaningBufferMins,
        now,
      });
    }

    return row;
  });

  if (buffersChanged) {
    await refreshSuiteCachedDailyAvailability({
      suiteId: conn.suiteId,
      timezone,
      extraDates: affectedDates,
      now,
      client,
    });
  }

  return updated;
}

/**
 * Disconnects a calendar connection, releases all of its active EXTERNAL_BUSY allocations,
 * re-projects any remaining calendar connections on the suite, and refreshes daily availability.
 */
export async function disconnectCalendarConnection(input: {
  connectionId: string;
  partnerOrgId?: string | null;
  now?: Date;
  client?: PrismaClient;
}) {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const conn = await client.calendarConnection.findUnique({
    where: { id: input.connectionId },
    include: { suite: { include: { location: true } } },
  });

  if (!conn) {
    throw new ApiError(404, "NOT_FOUND", "Agenda-koppeling niet gevonden.");
  }

  if (input.partnerOrgId && conn.partnerOrgId !== input.partnerOrgId) {
    throw new ApiError(403, "FORBIDDEN", "Deze agenda-koppeling hoort niet bij jouw organisatie.");
  }

  const affectedDates = new Set<string>();
  const timezone = conn.suite.location.timezone;

  await client.$transaction(async (tx) => {
    await acquireSuiteAdvisoryLock(tx, conn.suiteId);

    const extEvents = await tx.externalCalendarEvent.findMany({
      where: { connectionId: conn.id },
      select: { id: true, startUtc: true, endUtc: true },
    });
    const prepBufferMins = conn.applyBuffersToExternal ? conn.suite.prepBufferMins : 0;
    const cleaningBufferMins = conn.applyBuffersToExternal ? conn.suite.cleaningBufferMins : 0;

    for (const ev of extEvents) {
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
    }

    const extIds = extEvents.map((e) => e.id);
    if (extIds.length > 0) {
      await tx.$executeRaw`
        UPDATE "resource_allocations"
        SET "status" = 'RELEASED'::"AllocationStatus",
            "updated_at" = ${now}
        WHERE "external_event_id" = ANY(${extIds}::text[])
          AND "status" = 'ACTIVE'::"AllocationStatus"
      `;
    }

    await tx.calendarConnection.delete({ where: { id: conn.id } });

    // Re-project remaining external calendars on this suite so previously shadowed
    // intervals from another connection immediately re-expand cleanly.
    await reconcileSuiteExternalBusyAllocations(tx, {
      suiteId: conn.suiteId,
      suiteName: conn.suite.name,
      prepBufferMins: conn.suite.prepBufferMins,
      cleaningBufferMins: conn.suite.cleaningBufferMins,
      now,
    });
  });

  await refreshSuiteCachedDailyAvailability({
    suiteId: conn.suiteId,
    timezone,
    extraDates: affectedDates,
    now,
    client,
  });

  return { deleted: true, connectionId: conn.id, suiteId: conn.suiteId };
}

/**
 * Generates or rotates the secret token for a suite's optional outbound read-only `.ics` feed.
 * Stores only the SHA-256 hash in PostgreSQL and returns the raw token once.
 */
export async function rotateSuiteOutboundIcalToken(input: {
  suiteId: string;
  partnerOrgId: string;
  client?: PrismaClient;
}): Promise<{ token: string; feedPath: string }> {
  const client = input.client ?? prisma;
  const suite = await client.suite.findUnique({
    where: { id: input.suiteId },
    include: { location: true },
  });

  if (!suite || suite.location.partnerOrgId !== input.partnerOrgId) {
    throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden voor deze partnerorganisatie.");
  }

  const token = generateOpaqueSecret(24);
  const tokenHash = hashOpaqueToken(token);

  await client.suite.update({
    where: { id: suite.id },
    data: { outboundIcalTokenHash: tokenHash },
  });

  return {
    token,
    feedPath: `/api/v1/ical/suites/${token}.ics`,
  };
}

/**
 * Marks an OPEN BookingConflict as RESOLVED or DISMISSED with audit notes.
 */
export async function resolveBookingConflict(input: {
  conflictId: string;
  status: "RESOLVED" | "DISMISSED";
  resolvedByUserId: string;
  resolutionNotes?: string | null;
  now?: Date;
  client?: PrismaClient;
}) {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const existing = await client.bookingConflict.findUnique({
    where: { id: input.conflictId },
  });
  if (!existing) {
    throw new ApiError(404, "NOT_FOUND", "Boekingsconflict niet gevonden.");
  }

  return client.bookingConflict.update({
    where: { id: existing.id },
    data: {
      status: input.status,
      resolvedByUserId: input.resolvedByUserId,
      resolvedAt: now,
      resolutionNotes: input.resolutionNotes?.trim() ?? null,
      updatedAt: now,
    },
  });
}
