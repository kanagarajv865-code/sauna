import crypto from "node:crypto";
import { prisma, type Prisma, type PrismaClient } from "@privesauna/db";

function hashSessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  return crypto.createHash("sha256").update(token).digest("hex");
}
import {
  addMinutes,
  ApiError,
  DEFAULT_BOOKING_POLICY,
  utcToLocalDateString,
} from "@privesauna/shared";
import {
  acquireSuiteAdvisoryLock,
  expireStaleHoldsForSuite,
  insertActiveAllocation,
} from "./allocations";
import {
  recomputeSuiteDailyAvailability,
  validateSuiteSlotPolicy,
} from "./availability";
import { calculateSuiteQuote } from "./pricing";
import { tryAcquireOptionalSlotMutex } from "./redis-lock";
import type { BookingPolicyConfig, PricingSnapshot } from "./types";

export interface CreateBookingHoldInput {
  suiteId: string;
  guestStartUtc: Date;
  guestEndUtc: Date;
  guestCount: number;
  extrasCents?: number;
  idempotencyKey: string;
  userId?: string | null;
  sessionToken?: string | null;
  policy?: Partial<BookingPolicyConfig>;
  redisUrl?: string;
  now?: Date;
  client?: PrismaClient;
}

export interface BookingHoldResult {
  holdId: string;
  allocationId: string;
  suiteId: string;
  locationId: string;
  guestStartUtc: string;
  guestEndUtc: string;
  effectiveStartUtc: string;
  effectiveEndUtc: string;
  guestCount: number;
  expiresAtUtc: string;
  maxExpiresAtUtc: string;
  pricing: PricingSnapshot;
  idempotentReplay: boolean;
}

/**
 * Atomically acquires a temporary booking hold (default 12m TTL, max 15m cap).
 * Enforces idempotency, suite policy, calendar freshness, lazy expiry of stale holds,
 * PostgreSQL advisory lock, and PostgreSQL GiST exclusion constraint.
 */
export async function createBookingHold(
  input: CreateBookingHoldInput,
): Promise<BookingHoldResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const holdTtlMins = input.policy?.holdTtlMins ?? DEFAULT_BOOKING_POLICY.holdTtlMins;
  const holdMaxTtlMins = Math.max(
    holdTtlMins,
    input.policy?.holdMaxTtlMins ?? DEFAULT_BOOKING_POLICY.holdMaxTtlMins,
  );

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Een geldige Idempotency-Key (minimaal 8 tekens) is verplicht.",
    );
  }

  // Fast idempotency replay check before acquiring locks.
  const existing = await client.bookingHold.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { suite: true },
  });

  if (existing) {
    if (existing.status !== "ACTIVE" || existing.expiresAtUtc <= now) {
      throw new ApiError(410, "HOLD_EXPIRED", "Deze reserveringshold is verlopen.");
    }
    const existingAlloc = await client.$queryRaw<
      Array<{
        id: string;
        effective_start_utc: Date;
        effective_end_utc: Date;
      }>
    >`
      SELECT "id", lower("occupied_range") AS "effective_start_utc", upper("occupied_range") AS "effective_end_utc"
      FROM "resource_allocations"
      WHERE "hold_id" = ${existing.id} AND "status" = 'ACTIVE'::"AllocationStatus"
      LIMIT 1
    `;
    const alloc = existingAlloc[0];
    if (!alloc) {
      throw new ApiError(410, "HOLD_EXPIRED", "Deze reserveringshold is niet langer actief.");
    }

    return {
      holdId: existing.id,
      allocationId: alloc.id,
      suiteId: existing.suiteId,
      locationId: existing.suite.locationId,
      guestStartUtc: existing.guestStartUtc.toISOString(),
      guestEndUtc: existing.guestEndUtc.toISOString(),
      effectiveStartUtc: alloc.effective_start_utc.toISOString(),
      effectiveEndUtc: alloc.effective_end_utc.toISOString(),
      guestCount: existing.guestCount,
      expiresAtUtc: existing.expiresAtUtc.toISOString(),
      maxExpiresAtUtc: existing.maxExpiresAtUtc.toISOString(),
      pricing: existing.pricingSnapshotJson as unknown as PricingSnapshot,
      idempotentReplay: true,
    };
  }

  const mutex = await tryAcquireOptionalSlotMutex({
    ...(input.redisUrl ? { redisUrl: input.redisUrl } : {}),
    suiteId: input.suiteId,
    slotKey: input.guestStartUtc.toISOString(),
  });

  // Note: If optional Redis mutex is contended on the exact same slot key,
  // we still let PostgreSQL decide deterministically rather than blindly failing,
  // unless we want fast-fail. Letting PG advisory lock serialize guarantees 100% accuracy
  // even when another request with the same slotKey fails validation.
  try {
    const result = await client.$transaction(async (tx) => {
      await acquireSuiteAdvisoryLock(tx, input.suiteId);
      await expireStaleHoldsForSuite(tx, input.suiteId, now);

      // Re-check idempotency inside transaction to prevent duplicate race on same key.
      const replay = await tx.bookingHold.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { suite: true },
      });
      if (replay) {
        const allocRows = await tx.$queryRaw<
          Array<{
            id: string;
            effective_start_utc: Date;
            effective_end_utc: Date;
          }>
        >`
          SELECT "id", lower("occupied_range") AS "effective_start_utc", upper("occupied_range") AS "effective_end_utc"
          FROM "resource_allocations"
          WHERE "hold_id" = ${replay.id} AND "status" = 'ACTIVE'::"AllocationStatus"
          LIMIT 1
        `;
        const alloc = allocRows[0];
        if (replay.status !== "ACTIVE" || replay.expiresAtUtc <= now || !alloc) {
          throw new ApiError(410, "HOLD_EXPIRED", "Deze reserveringshold is verlopen.");
        }
        return {
          holdId: replay.id,
          allocationId: alloc.id,
          suiteId: replay.suiteId,
          locationId: replay.suite.locationId,
          guestStartUtc: replay.guestStartUtc.toISOString(),
          guestEndUtc: replay.guestEndUtc.toISOString(),
          effectiveStartUtc: alloc.effective_start_utc.toISOString(),
          effectiveEndUtc: alloc.effective_end_utc.toISOString(),
          guestCount: replay.guestCount,
          expiresAtUtc: replay.expiresAtUtc.toISOString(),
          maxExpiresAtUtc: replay.maxExpiresAtUtc.toISOString(),
          pricing: replay.pricingSnapshotJson as unknown as PricingSnapshot,
          idempotentReplay: true,
          localDate: utcToLocalDateString(replay.guestStartUtc, replay.suite.locationId ? "Europe/Amsterdam" : "Europe/Amsterdam"),
        };
      }

      const validated = await validateSuiteSlotPolicy(tx, {
        suiteId: input.suiteId,
        guestStartUtc: input.guestStartUtc,
        guestEndUtc: input.guestEndUtc,
        now,
      });

      const pricing = calculateSuiteQuote({
        suite: validated.suite,
        durationOptions: validated.suite.durationOptions,
        durationMins: validated.durationMins,
        guestCount: input.guestCount,
        ...(input.extrasCents !== undefined ? { extrasCents: input.extrasCents } : {}),
      });

      const expiresAtUtc = addMinutes(now, holdTtlMins);
      const maxExpiresAtUtc = addMinutes(now, holdMaxTtlMins);

      const hold = await tx.bookingHold.create({
        data: {
          suiteId: validated.suite.id,
          userId: input.userId ?? null,
          sessionTokenHash: hashSessionToken(input.sessionToken),
          idempotencyKey: input.idempotencyKey,
          guestStartUtc: input.guestStartUtc,
          guestEndUtc: input.guestEndUtc,
          effectiveStartUtc: validated.effectiveStartUtc,
          effectiveEndUtc: validated.effectiveEndUtc,
          durationMins: validated.durationMins,
          guestCount: input.guestCount,
          totalCents: pricing.totalCents,
          pricingSnapshotJson: pricing as unknown as Prisma.InputJsonValue,
          status: "ACTIVE",
          expiresAtUtc,
          maxExpiresAtUtc,
          createdAt: now,
          updatedAt: now,
        },
      });

      const allocation = await insertActiveAllocation(tx, {
        suiteId: validated.suite.id,
        kind: "HOLD",
        guestStartUtc: input.guestStartUtc,
        guestEndUtc: input.guestEndUtc,
        effectiveStartUtc: validated.effectiveStartUtc,
        effectiveEndUtc: validated.effectiveEndUtc,
        holdId: hold.id,
        createdByUserId: input.userId ?? null,
        expiresAtUtc,
        now,
      });

      return {
        holdId: hold.id,
        allocationId: allocation.id,
        suiteId: validated.suite.id,
        locationId: validated.suite.locationId,
        guestStartUtc: hold.guestStartUtc.toISOString(),
        guestEndUtc: hold.guestEndUtc.toISOString(),
        effectiveStartUtc: validated.effectiveStartUtc.toISOString(),
        effectiveEndUtc: validated.effectiveEndUtc.toISOString(),
        guestCount: hold.guestCount,
        expiresAtUtc: hold.expiresAtUtc.toISOString(),
        maxExpiresAtUtc: hold.maxExpiresAtUtc.toISOString(),
        pricing,
        idempotentReplay: false,
        localDate: validated.localDate,
      };
    });

    if (!result.idempotentReplay) {
      await recomputeSuiteDailyAvailability({
        suiteId: result.suiteId,
        localDates: [result.localDate],
        now,
        client,
      });
    }

    const { localDate: _ignored, ...publicResult } = result;
    return publicResult;
  } finally {
    await mutex.release();
  }
}

export interface ReleaseBookingHoldInput {
  holdId: string;
  actorUserId?: string | null;
  sessionToken?: string | null;
  reason?: string;
  now?: Date;
  client?: PrismaClient;
}

export async function releaseBookingHold(
  input: ReleaseBookingHoldInput,
): Promise<{ holdId: string; released: boolean }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const txResult = await client.$transaction(async (tx) => {
    const hold = await tx.bookingHold.findUnique({
      where: { id: input.holdId },
      include: { suite: { include: { location: true } } },
    });

    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    if (
      input.actorUserId &&
      hold.userId &&
      hold.userId !== input.actorUserId
    ) {
      throw new ApiError(403, "FORBIDDEN", "Je mag deze reserveringshold niet vrijgeven.");
    }

    const providedTokenHash = hashSessionToken(input.sessionToken);
    if (
      !input.actorUserId &&
      providedTokenHash &&
      hold.sessionTokenHash &&
      hold.sessionTokenHash !== providedTokenHash
    ) {
      throw new ApiError(403, "FORBIDDEN", "Ongeldige sessie voor deze reserveringshold.");
    }

    if (hold.status !== "ACTIVE") {
      return {
        released: false,
        suiteId: hold.suiteId,
        localDate: utcToLocalDateString(hold.guestStartUtc, hold.suite.location.timezone),
      };
    }

    await acquireSuiteAdvisoryLock(tx, hold.suiteId);

    await tx.bookingHold.update({
      where: { id: hold.id },
      data: {
        status: "RELEASED",
        releaseReason: input.reason ?? "USER_CANCELLED",
        updatedAt: now,
      },
    });

    await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'RELEASED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "hold_id" = ${hold.id}
        AND "status" = 'ACTIVE'::"AllocationStatus"
    `;

    return {
      released: true,
      suiteId: hold.suiteId,
      localDate: utcToLocalDateString(hold.guestStartUtc, hold.suite.location.timezone),
    };
  });

  if (txResult.released) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.suiteId,
      localDates: [txResult.localDate],
      now,
      client,
    });
  }

  return { holdId: input.holdId, released: txResult.released };
}

export interface ReapExpiredHoldsResult {
  expiredHoldCount: number;
  expiredBookingCount: number;
  refreshedSuiteDates: number;
}

/**
 * Batch expiry reaper invoked by the BullMQ `hold-expiry-reaper` worker every 60s.
 * Marks all expired ACTIVE holds as EXPIRED, expires any linked PENDING_PAYMENT bookings,
 * releases their resource allocations, and refreshes `suite_daily_availability`.
 */
export async function reapExpiredHolds(input?: {
  now?: Date;
  batchLimit?: number;
  client?: PrismaClient;
}): Promise<ReapExpiredHoldsResult> {
  const client = input?.client ?? prisma;
  const now = input?.now ?? new Date();
  const batchLimit = input?.batchLimit ?? 200;

  const expiredRows = await client.$transaction(async (tx) => {
    const staleHolds = await tx.bookingHold.findMany({
      where: {
        status: "ACTIVE",
        expiresAtUtc: { lte: now },
      },
      include: {
        suite: { include: { location: true } },
      },
      orderBy: { expiresAtUtc: "asc" },
      take: batchLimit,
    });

    if (staleHolds.length === 0) {
      return {
        expiredHoldCount: 0,
        expiredBookingCount: 0,
        affectedSuiteDates: [] as Array<{ suiteId: string; localDate: string }>,
      };
    }

    const holdIds = staleHolds.map((h) => h.id);

    await tx.bookingHold.updateMany({
      where: { id: { in: holdIds }, status: "ACTIVE" },
      data: {
        status: "EXPIRED",
        releaseReason: "TTL_EXPIRED",
        updatedAt: now,
      },
    });

    await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'EXPIRED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "hold_id" = ANY(${holdIds}::text[])
        AND "status" = 'ACTIVE'::"AllocationStatus"
    `;

    const expiredBookings = await tx.booking.updateMany({
      where: {
        holdId: { in: holdIds },
        status: "PENDING_PAYMENT",
      },
      data: {
        status: "EXPIRED",
        updatedAt: now,
      },
    });

    return {
      expiredHoldCount: staleHolds.length,
      expiredBookingCount: expiredBookings.count,
      affectedSuiteDates: staleHolds.map((h) => ({
        suiteId: h.suiteId,
        localDate: utcToLocalDateString(h.guestStartUtc, h.suite.location.timezone),
      })),
    };
  });

  // Group affected dates per suite and refresh daily availability read model.
  const datesBySuite = new Map<string, Set<string>>();
  for (const item of expiredRows.affectedSuiteDates) {
    let set = datesBySuite.get(item.suiteId);
    if (!set) {
      set = new Set<string>();
      datesBySuite.set(item.suiteId, set);
    }
    set.add(item.localDate);
  }

  let refreshedSuiteDates = 0;
  for (const [suiteId, dates] of datesBySuite.entries()) {
    refreshedSuiteDates += await recomputeSuiteDailyAvailability({
      suiteId,
      localDates: [...dates],
      now,
      client,
    });
  }

  return {
    expiredHoldCount: expiredRows.expiredHoldCount,
    expiredBookingCount: expiredRows.expiredBookingCount,
    refreshedSuiteDates,
  };
}
