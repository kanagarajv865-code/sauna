import crypto from "node:crypto";
import { prisma, type Prisma, type PrismaClient } from "@privesauna/db";
import {
  addMinutes,
  ApiError,
  DEFAULT_BOOKING_POLICY,
  utcToLocalDateString,
} from "@privesauna/shared";
import {
  acquireMultiSuiteAdvisoryLocks,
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

export function hashSessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  return crypto.createHash("sha256").update(trimmed).digest("hex");
}

export function verifySessionTokenHash(
  token: string | null | undefined,
  storedHash: string | null | undefined,
): boolean {
  const computed = hashSessionToken(token);
  if (!computed || !storedHash) return false;
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface HoldOwnershipCheckInput {
  hold: { userId: string | null; sessionTokenHash: string | null };
  actorUserId?: string | null | undefined;
  sessionToken?: string | null | undefined;
  action?: "release" | "book" | undefined;
  allowAdminOverride?: boolean | undefined;
  requireOwnershipProof?: boolean | undefined;
}

/**
 * Enforces strict hold ownership using constant-time session token comparison.
 * When `holdUserId` is set, guest `sessionToken` NEVER bypasses user ownership.
 * Rejects unowned holds (`holdUserId === null && holdSessionTokenHash === null`)
 * for non-admin callers unless `allowUnowned: true` is explicitly passed by an
 * internal fixture/programmatic caller.
 */
export function assertHoldAccess(input: {
  holdUserId: string | null;
  holdSessionTokenHash: string | null;
  actorUserId?: string | null;
  sessionToken?: string | null;
  isAdmin?: boolean;
  allowUnowned?: boolean;
  forbiddenMessage?: string;
}): void {
  if (input.isAdmin) {
    return;
  }

  const actorUserId = input.actorUserId ?? null;

  if (input.holdUserId !== null) {
    if (actorUserId !== input.holdUserId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        input.forbiddenMessage ?? "Deze reserveringshold behoort tot een andere gebruiker.",
      );
    }
    return;
  }

  if (input.holdSessionTokenHash !== null) {
    if (!verifySessionTokenHash(input.sessionToken, input.holdSessionTokenHash)) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        input.forbiddenMessage ?? "Ongeldige sessie voor deze reserveringshold.",
      );
    }
    return;
  }

  if (!input.allowUnowned) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      input.forbiddenMessage ?? "Je hebt geen toegang tot deze reserveringshold.",
    );
  }
}

/**
 * Enforces strict hold ownership so neither unauthenticated callers nor
 * mismatched users can hijack or release another actor's active hold.
 * When `hold.userId` is set, guest `sessionToken` NEVER bypasses user ownership.
 */
export function assertHoldOwnership(input: HoldOwnershipCheckInput): void {
  if (input.allowAdminOverride) {
    return;
  }

  const forbiddenMessage =
    input.action === "release"
      ? "Je mag deze reserveringshold niet vrijgeven."
      : "Deze reserveringshold behoort tot een andere gebruiker.";

  assertHoldAccess({
    holdUserId: input.hold.userId,
    holdSessionTokenHash: input.hold.sessionTokenHash,
    actorUserId: input.actorUserId ?? null,
    sessionToken: input.sessionToken ?? null,
    isAdmin: Boolean(input.allowAdminOverride),
    allowUnowned: !input.requireOwnershipProof,
    ...(input.hold.userId !== null
      ? { forbiddenMessage }
      : input.hold.sessionTokenHash === null && input.requireOwnershipProof
        ? { forbiddenMessage: "Geen geldige eigendomstoken voor deze reserveringshold." }
        : {}),
  });
}

function collectLocalDatesForInterval(
  startUtc: Date,
  endUtc: Date,
  timezone: string,
): string[] {
  const startDate = utcToLocalDateString(startUtc, timezone);
  // Subtract 1ms from the exclusive upper bound so an interval ending at 00:00 doesn't needlessly include the next day.
  const inclusiveEnd = new Date(Math.max(startUtc.getTime(), endUtc.getTime() - 1));
  const endDate = utcToLocalDateString(inclusiveEnd, timezone);
  return startDate === endDate ? [startDate] : [startDate, endDate];
}
/**
 * Enforces hold ownership for user-owned and guest-session-owned holds:
 * - User-owned holds (`userId !== null`) require matching `caller.userId`.
 * - Guest-owned holds (`userId === null && sessionTokenHash !== null`) require a matching
 *   `caller.sessionToken` (even when the guest signs in mid-checkout).
 */
export function assertHoldCallerAuthorized(
  hold: { userId: string | null; sessionTokenHash: string | null },
  caller: {
    userId?: string | null | undefined;
    sessionToken?: string | null | undefined;
  },
  message: string,
): void {
  if (hold.userId !== null) {
    if (!caller.userId || caller.userId !== hold.userId) {
      throw new ApiError(403, "FORBIDDEN", message);
    }
    return;
  }

  if (hold.sessionTokenHash !== null) {
    if (!verifySessionTokenHash(caller.sessionToken, hold.sessionTokenHash)) {
      throw new ApiError(403, "FORBIDDEN", message);
    }
  }
}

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
    include: { suite: { include: { location: true } } },
  });

  if (existing) {
    assertHoldAccess({
      holdUserId: existing.userId,
      holdSessionTokenHash: existing.sessionTokenHash,
      actorUserId: input.userId ?? null,
      sessionToken: input.sessionToken ?? null,
      allowUnowned: input.userId == null && !input.sessionToken,
      forbiddenMessage: "Deze Idempotency-Key behoort tot een andere reservering.",
    });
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
        include: { suite: { include: { location: true } } },
      });
      if (replay) {
        assertHoldAccess({
          holdUserId: replay.userId,
          holdSessionTokenHash: replay.sessionTokenHash,
          actorUserId: input.userId ?? null,
          sessionToken: input.sessionToken ?? null,
          allowUnowned: input.userId == null && !input.sessionToken,
          forbiddenMessage: "Deze Idempotency-Key behoort tot een andere reservering.",
        });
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
          localDates: collectLocalDatesForInterval(
            alloc.effective_start_utc,
            alloc.effective_end_utc,
            replay.suite.location.timezone,
          ),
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
          sessionTokenHash: input.userId ? null : hashSessionToken(input.sessionToken),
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
        localDates: collectLocalDatesForInterval(
          validated.effectiveStartUtc,
          validated.effectiveEndUtc,
          validated.timezone,
        ),
      };
    });

    if (!result.idempotentReplay) {
      await recomputeSuiteDailyAvailability({
        suiteId: result.suiteId,
        localDates: result.localDates,
        now,
        client,
      });
    }

    const { localDates: _ignored, ...publicResult } = result;
    return publicResult;
  } finally {
    await mutex.release();
  }
}

export interface ReleaseBookingHoldInput {
  holdId: string;
  actorUserId?: string | null;
  sessionToken?: string | null;
  allowAdminOverride?: boolean;
  isAdmin?: boolean;
  requireOwnershipProof?: boolean;
  reason?: string;
  now?: Date;
  client?: PrismaClient;
}

export async function releaseBookingHold(
  input: ReleaseBookingHoldInput,
): Promise<{ holdId: string; released: boolean }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const isAdminOverride = Boolean(input.allowAdminOverride || input.isAdmin);

  const txResult = await client.$transaction(async (tx) => {
    const initialHold = await tx.bookingHold.findUnique({
      where: { id: input.holdId },
      select: { id: true, suiteId: true },
    });

    if (!initialHold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    await acquireSuiteAdvisoryLock(tx, initialHold.suiteId);

    const hold = await tx.bookingHold.findUnique({
      where: { id: input.holdId },
      include: {
        suite: { include: { location: true } },
        booking: { select: { id: true, status: true } },
      },
    });

    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    assertHoldOwnership({
      hold,
      actorUserId: input.actorUserId ?? null,
      sessionToken: input.sessionToken ?? null,
      action: "release",
      allowAdminOverride: isAdminOverride,
      requireOwnershipProof: input.requireOwnershipProof,
    });

    const localDates = collectLocalDatesForInterval(
      hold.effectiveStartUtc ?? hold.guestStartUtc,
      hold.effectiveEndUtc ?? hold.guestEndUtc ?? hold.guestStartUtc,
      hold.suite.location.timezone,
    );

    if (
      hold.booking &&
      (hold.booking.status === "PENDING_PAYMENT" ||
        hold.booking.status === "CONFIRMED" ||
        hold.booking.status === "COMPLETED")
    ) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Deze reserveringshold is al gekoppeld aan een actieve boeking.",
      );
    }

    if (hold.status !== "ACTIVE") {
      return {
        released: false,
        suiteId: hold.suiteId,
        localDates,
      };
    }

    await tx.bookingHold.update({
      where: { id: hold.id },
      data: {
        status: "RELEASED",
        releaseReason: input.reason ?? (isAdminOverride ? "ADMIN_CANCELLED" : "USER_CANCELLED"),
        updatedAt: now,
      },
    });

    await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'RELEASED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "hold_id" = ${hold.id}
        AND "kind" = 'HOLD'::"AllocationKind"
        AND "status" = 'ACTIVE'::"AllocationStatus"
    `;

    return {
      released: true,
      suiteId: hold.suiteId,
      localDates,
    };
  });

  if (txResult.released) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.suiteId,
      localDates: txResult.localDates,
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

  const [candidateHolds, candidateOrphanAllocations] = await Promise.all([
    client.bookingHold.findMany({
      where: {
        status: "ACTIVE",
        expiresAtUtc: { lte: now },
      },
      select: { id: true, suiteId: true },
      orderBy: { expiresAtUtc: "asc" },
      take: batchLimit,
    }),
    client.$queryRaw<Array<{ id: string; suite_id: string }>>`
      SELECT "id", "suite_id"
      FROM "resource_allocations"
      WHERE "kind" = 'HOLD'::"AllocationKind"
        AND "status" = 'ACTIVE'::"AllocationStatus"
        AND "expires_at_utc" <= ${now}
      ORDER BY "expires_at_utc" ASC
      LIMIT ${batchLimit}
    `,
  ]);

  if (candidateHolds.length === 0 && candidateOrphanAllocations.length === 0) {
    return {
      expiredHoldCount: 0,
      expiredBookingCount: 0,
      refreshedSuiteDates: 0,
    };
  }

  const candidateHoldIds = candidateHolds.map((h) => h.id);
  const candidateAllocIds = candidateOrphanAllocations.map((a) => a.id);
  const candidateSuiteIds = [
    ...new Set([
      ...candidateHolds.map((h) => h.suiteId),
      ...candidateOrphanAllocations.map((a) => a.suite_id),
    ]),
  ];

  const expiredRows = await client.$transaction(async (tx) => {
    // Acquire deterministic per-suite advisory locks so concurrent hold extensions or
    // booking confirmations cannot race with hold expiration.
    await acquireMultiSuiteAdvisoryLocks(tx, candidateSuiteIds);

    const suiteRows = await tx.suite.findMany({
      where: { id: { in: candidateSuiteIds } },
      select: {
        id: true,
        location: { select: { timezone: true } },
      },
    });
    const tzBySuite = new Map(suiteRows.map((s) => [s.id, s.location.timezone]));

    const reapedHolds =
      candidateHoldIds.length > 0
        ? await tx.$queryRaw<
            Array<{
              id: string;
              suite_id: string;
              guest_start_utc: Date;
              guest_end_utc: Date;
              effective_start_utc: Date;
              effective_end_utc: Date;
            }>
          >`
            UPDATE "booking_holds"
            SET "status" = 'EXPIRED'::"HoldStatus",
                "release_reason" = 'TTL_EXPIRED',
                "updated_at" = ${now}
            WHERE "id" = ANY(${candidateHoldIds}::text[])
              AND "status" = 'ACTIVE'::"HoldStatus"
              AND "expires_at_utc" <= ${now}
            RETURNING
              "id",
              "suite_id",
              "guest_start_utc",
              "guest_end_utc",
              "effective_start_utc",
              "effective_end_utc"
          `
        : [];

    const reapedHoldIds = reapedHolds.map((h) => h.id);
    const reapedHoldIdSet = new Set(reapedHoldIds);

    // Strictly restrict allocation expiry to ACTIVE HOLD rows whose expires_at_utc <= now
    // so a concurrently confirmed BOOKING allocation (which retains hold_id) can never be expired.
    const reapedAllocations = await tx.$queryRaw<
      Array<{
        id: string;
        suite_id: string;
        hold_id: string | null;
        guest_start_utc: Date;
        guest_end_utc: Date;
      }>
    >`
      UPDATE "resource_allocations"
      SET "status" = 'EXPIRED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "kind" = 'HOLD'::"AllocationKind"
        AND "status" = 'ACTIVE'::"AllocationStatus"
        AND "expires_at_utc" <= ${now}
        AND (
          "hold_id" = ANY(${reapedHoldIds}::text[])
          OR "id" = ANY(${candidateAllocIds}::text[])
        )
      RETURNING "id", "suite_id", "hold_id", "guest_start_utc", "guest_end_utc"
    `;

    // Sync any booking_hold rows whose expired HOLD allocation was reaped as an orphan.
    const extraHoldIdsFromAllocs = reapedAllocations
      .map((a) => a.hold_id)
      .filter((id): id is string => id !== null && !reapedHoldIdSet.has(id));

    const extraReapedHoldIds = new Set<string>();
    if (extraHoldIdsFromAllocs.length > 0) {
      const syncedHolds = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE "booking_holds"
        SET "status" = 'EXPIRED'::"HoldStatus",
            "release_reason" = 'TTL_EXPIRED',
            "updated_at" = ${now}
        WHERE "id" = ANY(${extraHoldIdsFromAllocs}::text[])
          AND "status" = 'ACTIVE'::"HoldStatus"
          AND "expires_at_utc" <= ${now}
        RETURNING "id"
      `;
      for (const row of syncedHolds) {
        extraReapedHoldIds.add(row.id);
      }
    }

    // Expire PENDING_PAYMENT bookings only for holds that are confirmed EXPIRED.
    const allExpiredHoldIds = [...new Set([...reapedHoldIds, ...extraHoldIdsFromAllocs])];
    let expiredBookingCount = 0;

    if (allExpiredHoldIds.length > 0) {
      const bookingsToExpire = await tx.booking.findMany({
        where: {
          holdId: { in: allExpiredHoldIds },
          status: "PENDING_PAYMENT",
          hold: { status: "EXPIRED" },
        },
        select: { id: true },
      });

      if (bookingsToExpire.length > 0) {
        const bookingIds = bookingsToExpire.map((b) => b.id);
        const updatedBookings = await tx.booking.updateMany({
          where: {
            id: { in: bookingIds },
            status: "PENDING_PAYMENT",
          },
          data: {
            status: "EXPIRED",
            updatedAt: now,
          },
        });
        expiredBookingCount = updatedBookings.count;

        await tx.bookingStatusHistory.createMany({
          data: bookingIds.map((bookingId) => ({
            bookingId,
            fromStatus: "PENDING_PAYMENT",
            toStatus: "EXPIRED",
            reason: "HOLD_TTL_EXPIRED",
            createdAt: now,
          })),
        });
      }
    }

    const affectedSuiteDates: Array<{ suiteId: string; localDate: string }> = [];
    for (const h of reapedHolds) {
      const tz = tzBySuite.get(h.suite_id) ?? "Europe/Amsterdam";
      affectedSuiteDates.push(
        { suiteId: h.suite_id, localDate: utcToLocalDateString(h.effective_start_utc, tz) },
        { suiteId: h.suite_id, localDate: utcToLocalDateString(h.guest_start_utc, tz) },
        { suiteId: h.suite_id, localDate: utcToLocalDateString(h.guest_end_utc, tz) },
        { suiteId: h.suite_id, localDate: utcToLocalDateString(h.effective_end_utc, tz) },
      );
    }

    let orphanAllocationCount = 0;
    for (const a of reapedAllocations) {
      if (a.hold_id && reapedHoldIdSet.has(a.hold_id)) {
        continue;
      }
      if (!a.hold_id || !extraReapedHoldIds.has(a.hold_id)) {
        orphanAllocationCount += 1;
      }
      const tz = tzBySuite.get(a.suite_id) ?? "Europe/Amsterdam";
      affectedSuiteDates.push(
        { suiteId: a.suite_id, localDate: utcToLocalDateString(a.guest_start_utc, tz) },
        { suiteId: a.suite_id, localDate: utcToLocalDateString(a.guest_end_utc, tz) },
      );
    }

    return {
      expiredHoldCount: reapedHolds.length + extraReapedHoldIds.size + orphanAllocationCount,
      expiredBookingCount,
      affectedSuiteDates,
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
