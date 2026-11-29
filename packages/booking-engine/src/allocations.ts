import crypto from "node:crypto";
import type { AllocationKind, Prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { isPgExclusionViolation } from "./types";

export type TxClient = Prisma.TransactionClient;

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock per suite_id.
 * Serializes concurrent hold expiry + insertion on the same suite without
 * blocking mutations on any other suite in the same location.
 */
export async function acquireSuiteAdvisoryLock(
  tx: TxClient,
  suiteId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${suiteId}, 0))`;
}

/**
 * Locks multiple suite_ids in deterministic ascending order to eliminate deadlocks
 * during cross-suite atomic rescheduling.
 */
export async function acquireMultiSuiteAdvisoryLocks(
  tx: TxClient,
  suiteIds: readonly string[],
): Promise<void> {
  const uniqueSorted = [...new Set(suiteIds)].sort();
  for (const suiteId of uniqueSorted) {
    await acquireSuiteAdvisoryLock(tx, suiteId);
  }
}

/**
 * Lazy-expires any ACTIVE HOLD allocations whose `expires_at_utc <= now`
 * inside the same write transaction before inserting a new allocation.
 * Required because PostgreSQL partial exclusion index predicates cannot call NOW().
 */
export async function expireStaleHoldsForSuite(
  tx: TxClient,
  suiteId: string,
  now: Date,
): Promise<number> {
  const expiredAllocations = await tx.$queryRaw<Array<{ hold_id: string | null }>>`
    UPDATE "resource_allocations"
    SET "status" = 'EXPIRED'::"AllocationStatus",
        "updated_at" = ${now}
    WHERE "suite_id" = ${suiteId}
      AND "kind" = 'HOLD'::"AllocationKind"
      AND "status" = 'ACTIVE'::"AllocationStatus"
      AND "expires_at_utc" <= ${now}
    RETURNING "hold_id"
  `;

  if (expiredAllocations.length === 0) {
    return 0;
  }

  const holdIds = expiredAllocations
    .map((row) => row.hold_id)
    .filter((id): id is string => id !== null);

  if (holdIds.length > 0) {
    await tx.bookingHold.updateMany({
      where: {
        id: { in: holdIds },
        status: "ACTIVE",
      },
      data: {
        status: "EXPIRED",
        releaseReason: "TTL_EXPIRED",
        updatedAt: now,
      },
    });

    // Expire any linked PENDING_PAYMENT bookings whose hold lapsed and record status history.
    const bookingsToExpire = await tx.booking.findMany({
      where: {
        holdId: { in: holdIds },
        status: "PENDING_PAYMENT",
      },
      select: { id: true },
    });

    if (bookingsToExpire.length > 0) {
      const bookingIds = bookingsToExpire.map((b) => b.id);
      await tx.booking.updateMany({
        where: {
          id: { in: bookingIds },
          status: "PENDING_PAYMENT",
        },
        data: {
          status: "EXPIRED",
          updatedAt: now,
        },
      });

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

  return expiredAllocations.length;
}

export async function insertActiveAllocation(
  tx: TxClient,
  input: {
    suiteId: string;
    kind: AllocationKind;
    guestStartUtc: Date;
    guestEndUtc: Date;
    effectiveStartUtc: Date;
    effectiveEndUtc: Date;
    holdId?: string | null;
    bookingId?: string | null;
    externalEventId?: string | null;
    manualBlockReason?: string | null;
    createdByUserId?: string | null;
    expiresAtUtc?: Date | null;
    now: Date;
  },
): Promise<{ id: string }> {
  const id = `alloc_${crypto.randomUUID().replace(/-/g, "")}`;

  try {
    await tx.$executeRaw`
      INSERT INTO "resource_allocations" (
        "id",
        "suite_id",
        "kind",
        "status",
        "guest_start_utc",
        "guest_end_utc",
        "occupied_range",
        "hold_id",
        "booking_id",
        "external_event_id",
        "manual_block_reason",
        "created_by_user_id",
        "expires_at_utc",
        "created_at",
        "updated_at"
      )
      VALUES (
        ${id},
        ${input.suiteId},
        ${input.kind}::"AllocationKind",
        'ACTIVE'::"AllocationStatus",
        ${input.guestStartUtc},
        ${input.guestEndUtc},
        tstzrange(${input.effectiveStartUtc}::timestamptz, ${input.effectiveEndUtc}::timestamptz, '[)'),
        ${input.holdId ?? null},
        ${input.bookingId ?? null},
        ${input.externalEventId ?? null},
        ${input.manualBlockReason ?? null},
        ${input.createdByUserId ?? null},
        ${input.expiresAtUtc ?? null},
        ${input.now},
        ${input.now}
      )
    `;
  } catch (error) {
    if (isPgExclusionViolation(error)) {
      throw new ApiError(
        409,
        "SLOT_UNAVAILABLE",
        "Het gekozen tijdslot is niet langer beschikbaar (inclusief voorbereidings- en schoonmaaktijd).",
      );
    }
    throw error;
  }

  return { id };
}

export interface BlockingAllocationInterval {
  id: string;
  kind: AllocationKind;
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
}

export async function queryBlockingAllocationsForWindow(
  txOrClient: TxClient | { $queryRaw: TxClient["$queryRaw"] },
  input: {
    suiteId: string;
    windowStartUtc: Date;
    windowEndUtc: Date;
    now: Date;
  },
): Promise<readonly BlockingAllocationInterval[]> {
  const rows = await txOrClient.$queryRaw<
    Array<{
      id: string;
      kind: AllocationKind;
      effective_start_utc: Date;
      effective_end_utc: Date;
    }>
  >`
    SELECT
      "id",
      "kind",
      lower("occupied_range") AS "effective_start_utc",
      upper("occupied_range") AS "effective_end_utc"
    FROM "resource_allocations"
    WHERE "suite_id" = ${input.suiteId}
      AND "status" = 'ACTIVE'::"AllocationStatus"
      AND ("kind" <> 'HOLD'::"AllocationKind" OR "expires_at_utc" > ${input.now})
      AND "occupied_range" && tstzrange(${input.windowStartUtc}::timestamptz, ${input.windowEndUtc}::timestamptz, '[)')
    ORDER BY lower("occupied_range") ASC
  `;

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    effectiveStartUtc: row.effective_start_utc,
    effectiveEndUtc: row.effective_end_utc,
  }));
}
