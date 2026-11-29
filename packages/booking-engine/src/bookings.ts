import crypto from "node:crypto";
import {
  prisma,
  type BookingStatus,
  type DiscountKind,
  type Prisma,
  type PrismaClient,
} from "@privesauna/db";
import {
  addMinutes,
  ApiError,
  calculateBpsCents,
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
import { assertHoldOwnership } from "./holds";
import {
  qualifyBookingDiscountInTx,
  recordBookingDiscountRedemptionInTx,
  reserveDiscountInTx,
  reverseBookingDiscountInTx,
} from "./discounts";
import {
  applyDiscountToPricingSnapshot,
  buildCancellationPolicySnapshot,
  calculateSuiteQuote,
  evaluateCancellationRefund,
} from "./pricing";
import {
  assertBookingTransition,
  isPgExclusionViolation,
  type CancellationPolicySnapshot,
  type CancellationRefundDecision,
  type PricingSnapshot,
} from "./types";

const BOOKING_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function collectLocalDatesForInterval(
  startUtc: Date,
  endUtc: Date,
  timezone: string,
): string[] {
  const startDate = utcToLocalDateString(startUtc, timezone);
  const inclusiveEnd = new Date(Math.max(startUtc.getTime(), endUtc.getTime() - 1));
  const endDate = utcToLocalDateString(inclusiveEnd, timezone);
  return startDate === endDate ? [startDate] : [startDate, endDate];
}
export function generateBookingNumber(now: Date = new Date()): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += BOOKING_CODE_ALPHABET[(bytes[i] ?? 0) % BOOKING_CODE_ALPHABET.length];
  }
  return `ES-${yy}${mm}-${suffix}`;
}

export interface BookingSummary {
  id: string;
  bookingNumber: string;
  locationId: string;
  partnerOrgId: string;
  suiteId: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  guestStartUtc: string;
  guestEndUtc: string;
  effectiveStartUtc: string;
  effectiveEndUtc: string;
  durationMins: number;
  guestCount: number;
  status: BookingStatus;
  source: string;
  currency: "EUR";
  subtotalCents: number;
  extrasCents: number;
  discountCents: number;
  vatCents: number;
  totalCents: number;
  appliedDiscount?: {
    kind: DiscountKind;
    code: string;
    discountCents: number;
  } | null;
  cancellationPolicy: CancellationPolicySnapshot;
}

function toBookingSummary(row: {
  id: string;
  bookingNumber: string;
  locationId: string;
  partnerOrgId: string;
  suiteId: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  guestStartUtc: Date;
  guestEndUtc: Date;
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
  durationMins: number;
  guestCount: number;
  status: BookingStatus;
  source: string;
  subtotalCents: number;
  extrasCents: number;
  discountCents: number;
  vatCents: number;
  totalCents: number;
  cancellationPolicySnapshotJson: unknown;
  discountRedemption?: {
    kind: DiscountKind;
    code: string;
    discountCents: number;
  } | null;
}): BookingSummary {
  return {
    id: row.id,
    bookingNumber: row.bookingNumber,
    locationId: row.locationId,
    partnerOrgId: row.partnerOrgId,
    suiteId: row.suiteId,
    customerId: row.customerId,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    customerPhone: row.customerPhone,
    guestStartUtc: row.guestStartUtc.toISOString(),
    guestEndUtc: row.guestEndUtc.toISOString(),
    effectiveStartUtc: row.effectiveStartUtc.toISOString(),
    effectiveEndUtc: row.effectiveEndUtc.toISOString(),
    durationMins: row.durationMins,
    guestCount: row.guestCount,
    status: row.status,
    source: row.source,
    currency: "EUR",
    subtotalCents: row.subtotalCents,
    extrasCents: row.extrasCents,
    discountCents: row.discountCents,
    vatCents: row.vatCents,
    totalCents: row.totalCents,
    ...(row.discountRedemption !== undefined
      ? {
          appliedDiscount: row.discountRedemption
            ? {
                kind: row.discountRedemption.kind,
                code: row.discountRedemption.code,
                discountCents: row.discountRedemption.discountCents,
              }
            : null,
        }
      : {}),
    cancellationPolicy:
      row.cancellationPolicySnapshotJson as unknown as CancellationPolicySnapshot,
  };
}

export interface CreateBookingFromHoldInput {
  holdId: string;
  idempotencyKey: string;
  customerUserId?: string | null;
  sessionToken?: string | null;
  allowAdminOverride?: boolean;
  requireOwnershipProof?: boolean;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  discountCode?: string | null;
  notes?: string | null;
  now?: Date;
  client?: PrismaClient;
}

export interface BookingReplayOwnershipInput {
  booking: {
    customerId: string | null;
    hold?: { userId: string | null; sessionTokenHash: string | null } | null;
  };
  actorUserId?: string | null | undefined;
  sessionToken?: string | null | undefined;
  allowAdminOverride?: boolean | undefined;
  requireOwnershipProof?: boolean | undefined;
}

/**
 * Verifies that a caller replaying `createBookingFromHold` via `idempotencyKey`
 * actually owns the existing booking. When `requireOwnershipProof` is true and
 * neither a hold ownership token nor a customer user ID exists on the booking
 * (e.g. a guest booking whose hold was purged), replay is denied rather than
 * leaking booking PII.
 */
export function assertBookingReplayOwnership(input: BookingReplayOwnershipInput): void {
  if (input.allowAdminOverride) {
    return;
  }

  const ownerUserId = input.booking.customerId ?? input.booking.hold?.userId ?? null;
  if (ownerUserId !== null) {
    if (!input.actorUserId || input.actorUserId !== ownerUserId) {
      throw new ApiError(403, "FORBIDDEN", "Deze boeking behoort tot een andere gebruiker.");
    }
    return;
  }

  if (input.booking.hold) {
    assertHoldOwnership({
      hold: {
        userId: input.booking.customerId ?? input.booking.hold.userId,
        sessionTokenHash: input.booking.hold.sessionTokenHash,
      },
      actorUserId: input.actorUserId,
      sessionToken: input.sessionToken,
      action: "book",
      allowAdminOverride: input.allowAdminOverride,
      requireOwnershipProof: input.requireOwnershipProof,
    });
    if (input.booking.hold.sessionTokenHash !== null) {
      return;
    }
  }

  if (input.requireOwnershipProof) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Eigendom van deze gastboeking kan niet meer worden geverifieerd.",
    );
  }

  if (input.actorUserId || input.sessionToken) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Deze Idempotency-Key behoort tot een andere boeking.",
    );
  }
}

export async function createBookingFromHold(
  input: CreateBookingFromHoldInput,
): Promise<{ booking: BookingSummary; holdExpiresAtUtc: string; idempotentReplay: boolean }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Een geldige Idempotency-Key (minimaal 8 tekens) is verplicht.",
    );
  }

  const existing = await client.booking.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { hold: true, discountRedemption: true },
  });
  if (existing) {
    assertBookingReplayOwnership({
      booking: existing,
      actorUserId: input.customerUserId ?? null,
      sessionToken: input.sessionToken ?? null,
      allowAdminOverride: input.allowAdminOverride,
      requireOwnershipProof: input.requireOwnershipProof,
    });
    if (existing.holdId && existing.holdId !== input.holdId) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Deze Idempotency-Key hoort al bij een andere boeking.",
      );
    }
    return {
      booking: toBookingSummary(existing),
      holdExpiresAtUtc: (existing.hold?.expiresAtUtc ?? now).toISOString(),
      idempotentReplay: true,
    };
  }

  const txResult = await client.$transaction(async (tx) => {
    const hold = await tx.bookingHold.findUnique({
      where: { id: input.holdId },
      include: {
        suite: { include: { location: true } },
        booking: true,
      },
    });

    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    await acquireSuiteAdvisoryLock(tx, hold.suiteId);
    await expireStaleHoldsForSuite(tx, hold.suiteId, now);

    const freshHold = await tx.bookingHold.findUnique({
      where: { id: hold.id },
      include: {
        suite: { include: { location: true } },
        booking: true,
      },
    });

    if (!freshHold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    assertHoldOwnership({
      hold: freshHold,
      actorUserId: input.customerUserId ?? null,
      sessionToken: input.sessionToken ?? null,
      action: "book",
      allowAdminOverride: input.allowAdminOverride,
      requireOwnershipProof: input.requireOwnershipProof,
    });

    const replay = await tx.booking.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { hold: true, discountRedemption: true },
    });
    if (replay) {
      assertBookingReplayOwnership({
        booking: replay,
        actorUserId: input.customerUserId ?? null,
        sessionToken: input.sessionToken ?? null,
        allowAdminOverride: input.allowAdminOverride,
        requireOwnershipProof: input.requireOwnershipProof,
      });
      if (replay.holdId && replay.holdId !== freshHold.id) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Deze Idempotency-Key hoort al bij een andere boeking.",
        );
      }
      return {
        booking: toBookingSummary(replay),
        holdExpiresAtUtc: (replay.hold?.expiresAtUtc ?? freshHold.expiresAtUtc).toISOString(),
        idempotentReplay: true,
        shouldRefreshAvailability: false,
        suiteId: freshHold.suiteId,
        localDate: utcToLocalDateString(
          freshHold.guestStartUtc,
          freshHold.suite.location.timezone,
        ),
      };
    }

    if (freshHold.status !== "ACTIVE" || freshHold.expiresAtUtc <= now) {
      throw new ApiError(
        410,
        "HOLD_EXPIRED",
        "Je tijdelijke reservering is verlopen. Kies opnieuw een tijdslot.",
      );
    }

    if (freshHold.booking) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Er bestaat al een boeking voor deze reserveringshold.",
      );
    }

    const basePricing = freshHold.pricingSnapshotJson as unknown as PricingSnapshot;
    const grossCents =
      basePricing.baseDurationPriceCents +
      basePricing.extraGuestsCents +
      basePricing.extrasCents;
    const normalizedCustomerEmail = input.customerEmail.trim().toLowerCase();
    const resolvedCustomerUserId = input.customerUserId ?? freshHold.userId ?? null;

    let finalPricing = basePricing;
    let reservedDiscount = null;

    if (input.discountCode && input.discountCode.trim().length > 0) {
      reservedDiscount = await reserveDiscountInTx(tx, {
        code: input.discountCode,
        subtotalCents: grossCents,
        partnerOrgId: freshHold.suite.location.partnerOrgId,
        customerEmail: normalizedCustomerEmail,
        customerUserId: resolvedCustomerUserId,
        now,
      });
      finalPricing = applyDiscountToPricingSnapshot(
        basePricing,
        reservedDiscount.validated.discountCents,
      );
    }

    const immediatelyConfirmed = finalPricing.totalCents === 0;

    // Extend hold slightly during active checkout handoff when payment is still required,
    // strictly capped at maxExpiresAtUtc (15 min).
    const extendedExpiry = new Date(
      Math.min(freshHold.maxExpiresAtUtc.getTime(), addMinutes(now, 3).getTime()),
    );
    const effectiveExpiry =
      extendedExpiry.getTime() > freshHold.expiresAtUtc.getTime()
        ? extendedExpiry
        : freshHold.expiresAtUtc;

    if (!immediatelyConfirmed && effectiveExpiry.getTime() > freshHold.expiresAtUtc.getTime()) {
      await tx.bookingHold.update({
        where: { id: freshHold.id },
        data: { expiresAtUtc: effectiveExpiry, updatedAt: now },
      });
      await tx.$executeRaw`
        UPDATE "resource_allocations"
        SET "expires_at_utc" = ${effectiveExpiry}, "updated_at" = ${now}
        WHERE "hold_id" = ${freshHold.id}
          AND "status" = 'ACTIVE'::"AllocationStatus"
      `;
    }

    const depositBps = freshHold.suite.location.depositBps;
    const depositDueCents =
      depositBps > 0 && finalPricing.totalCents > 0
        ? Math.min(finalPricing.totalCents, calculateBpsCents(finalPricing.totalCents, depositBps))
        : 0;
    const cancellationPolicy = buildCancellationPolicySnapshot(
      freshHold.suite.location.cancellationPolicyType,
      freshHold.suite.location.cancellationPolicyJson,
    );

    const booking = await tx.booking.create({
      data: {
        bookingNumber: generateBookingNumber(now),
        locationId: freshHold.suite.locationId,
        partnerOrgId: freshHold.suite.location.partnerOrgId,
        suiteId: freshHold.suiteId,
        customerId: resolvedCustomerUserId,
        customerName: input.customerName.trim(),
        customerEmail: normalizedCustomerEmail,
        customerPhone: input.customerPhone?.trim() ?? null,
        guestStartUtc: freshHold.guestStartUtc,
        guestEndUtc: freshHold.guestEndUtc,
        effectiveStartUtc: freshHold.effectiveStartUtc,
        effectiveEndUtc: freshHold.effectiveEndUtc,
        durationMins: freshHold.durationMins,
        guestCount: freshHold.guestCount,
        source: "WEB",
        status: immediatelyConfirmed ? "CONFIRMED" : "PENDING_PAYMENT",
        subtotalCents: finalPricing.subtotalCents,
        extrasCents: finalPricing.extrasCents,
        discountCents: finalPricing.discountCents,
        vatCents: finalPricing.vatCents,
        totalCents: finalPricing.totalCents,
        depositDueCents,
        cancellationPolicySnapshotJson:
          cancellationPolicy as unknown as Prisma.InputJsonValue,
        idempotencyKey: input.idempotencyKey,
        holdId: freshHold.id,
        createdAt: now,
        updatedAt: now,
      },
    });

    let appliedDiscount: {
      kind: DiscountKind;
      code: string;
      discountCents: number;
    } | null = null;

    if (reservedDiscount) {
      appliedDiscount = await recordBookingDiscountRedemptionInTx(tx, {
        bookingId: booking.id,
        customerName: input.customerName,
        reserved: reservedDiscount,
        immediatelyConfirmed,
        now,
      });
    }

    if (immediatelyConfirmed) {
      await tx.$executeRaw`
        UPDATE "resource_allocations"
        SET "kind" = 'BOOKING'::"AllocationKind",
            "booking_id" = ${booking.id},
            "expires_at_utc" = NULL,
            "updated_at" = ${now}
        WHERE "hold_id" = ${freshHold.id}
          AND "status" = 'ACTIVE'::"AllocationStatus"
      `;

      await tx.bookingHold.update({
        where: { id: freshHold.id },
        data: { status: "CONVERTED", updatedAt: now },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: null,
          toStatus: "CONFIRMED",
          actorUserId: input.customerUserId ?? null,
          reason: input.notes?.trim()
            ? `BOOKING_CONFIRMED_FULLY_COVERED_BY_DISCOUNT: ${input.notes.trim()}`
            : "BOOKING_CONFIRMED_FULLY_COVERED_BY_DISCOUNT",
          createdAt: now,
        },
      });

      await tx.calendarOutboxJob.create({
        data: {
          suiteId: freshHold.suiteId,
          bookingId: booking.id,
          operation: "CREATE",
          status: "PENDING",
          nextRetryAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });
    } else {
      await tx.$executeRaw`
        UPDATE "resource_allocations"
        SET "booking_id" = ${booking.id}, "updated_at" = ${now}
        WHERE "hold_id" = ${freshHold.id}
          AND "status" = 'ACTIVE'::"AllocationStatus"
      `;

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: null,
          toStatus: "PENDING_PAYMENT",
          actorUserId: input.customerUserId ?? null,
          reason: input.notes?.trim()
            ? `BOOKING_CREATED_FROM_HOLD: ${input.notes.trim()}`
            : "BOOKING_CREATED_FROM_HOLD",
          createdAt: now,
        },
      });
    }

    return {
      booking: toBookingSummary({ ...booking, discountRedemption: appliedDiscount }),
      holdExpiresAtUtc: effectiveExpiry.toISOString(),
      idempotentReplay: false,
      shouldRefreshAvailability: immediatelyConfirmed,
      suiteId: freshHold.suiteId,
      localDate: utcToLocalDateString(
        freshHold.guestStartUtc,
        freshHold.suite.location.timezone,
      ),
    };
  });

  if (txResult.shouldRefreshAvailability) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.suiteId,
      localDates: [txResult.localDate],
      now,
      client,
    });
  }

  return {
    booking: txResult.booking,
    holdExpiresAtUtc: txResult.holdExpiresAtUtc,
    idempotentReplay: txResult.idempotentReplay,
  };
}

export type ConfirmBookingOutcome =
  | "CONFIRMED"
  | "ALREADY_CONFIRMED"
  | "CONFIRMED_LATE_REACQUIRED"
  | "CONFLICT_REQUIRES_REFUND";

export interface ConfirmBookingResult {
  outcome: ConfirmBookingOutcome;
  booking: BookingSummary;
}

/**
 * Confirms a booking (typically triggered by Mollie payment webhook).
 * - Idempotent if already CONFIRMED.
 * - Atomically converts active HOLD allocation -> permanent BOOKING allocation.
 * - Handles late payment webhooks after hold expiry: attempts atomic re-acquire;
 *   if another booking already took the slot (23P01), NEVER double-books and returns
 *   `CONFLICT_REQUIRES_REFUND` so the payment adapter triggers an automatic full refund.
 */
export async function confirmBooking(input: {
  bookingId: string;
  actorUserId?: string | null;
  reason?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<ConfirmBookingResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const txResult = await client.$transaction(async (tx) => {
    const initialBooking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, suiteId: true },
    });

    if (!initialBooking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    await acquireSuiteAdvisoryLock(tx, initialBooking.suiteId);
    await expireStaleHoldsForSuite(tx, initialBooking.suiteId, now);

    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      include: {
        suite: { include: { location: true } },
        hold: true,
      },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    if (booking.status === "CONFIRMED") {
      return {
        outcome: "ALREADY_CONFIRMED" as ConfirmBookingOutcome,
        booking: toBookingSummary(booking),
        suiteId: booking.suiteId,
        localDate: utcToLocalDateString(booking.guestStartUtc, booking.suite.location.timezone),
        shouldRefresh: false,
      };
    }

    assertBookingTransition(booking.status, "CONFIRMED");

    const activeAllocRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "resource_allocations"
      WHERE "booking_id" = ${booking.id}
        AND "status" = 'ACTIVE'::"AllocationStatus"
      LIMIT 1
    `;

    const activeAlloc = activeAllocRows[0];
    const localDate = utcToLocalDateString(
      booking.guestStartUtc,
      booking.suite.location.timezone,
    );

    if (activeAlloc) {
      let activeDiscountConflict: { reason: string; kind: DiscountKind; code: string } | null =
        null;
      await tx.$executeRaw`SAVEPOINT sp_confirm_active`;
      const discountResult = await qualifyBookingDiscountInTx(tx, {
        bookingId: booking.id,
        now,
      });
      if (!discountResult.ok) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT sp_confirm_active`;
        await tx.$executeRaw`RELEASE SAVEPOINT sp_confirm_active`;
        activeDiscountConflict = {
          reason: discountResult.reason,
          kind: discountResult.kind,
          code: discountResult.code,
        };
      } else {
        await tx.$executeRaw`
          UPDATE "resource_allocations"
          SET "kind" = 'BOOKING'::"AllocationKind",
              "expires_at_utc" = NULL,
              "updated_at" = ${now}
          WHERE "id" = ${activeAlloc.id}
        `;

        if (booking.holdId) {
          await tx.bookingHold.update({
            where: { id: booking.holdId },
            data: { status: "CONVERTED", updatedAt: now },
          });
        }
        await tx.$executeRaw`RELEASE SAVEPOINT sp_confirm_active`;
      }

      if (activeDiscountConflict) {
        await tx.$executeRaw`
          UPDATE "resource_allocations"
          SET "status" = 'EXPIRED'::"AllocationStatus",
              "updated_at" = ${now}
          WHERE "id" = ${activeAlloc.id}
        `;

        if (booking.holdId) {
          await tx.bookingHold.updateMany({
            where: { id: booking.holdId, status: "ACTIVE" },
            data: {
              status: "EXPIRED",
              releaseReason: "DISCOUNT_REDEBIT_CONFLICT",
              updatedAt: now,
            },
          });
        }

        const expiredBooking =
          booking.status === "PENDING_PAYMENT"
            ? await tx.booking.update({
                where: { id: booking.id },
                data: { status: "EXPIRED", updatedAt: now },
              })
            : booking;

        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: booking.status,
            toStatus: expiredBooking.status,
            actorUserId: input.actorUserId ?? null,
            reason: "DISCOUNT_REDEBIT_CONFLICT_REQUIRES_REFUND",
            createdAt: now,
          },
        });

        await tx.bookingConflict.create({
          data: {
            suiteId: booking.suiteId,
            bookingId: booking.id,
            conflictType: "LATE_PAYMENT_SLOT_CONFLICT",
            severity: "CRITICAL",
            status: "OPEN",
            summary: `Payment confirmation for booking ${booking.bookingNumber} failed discount qualification (${activeDiscountConflict.kind} ${activeDiscountConflict.code}: ${activeDiscountConflict.reason}); automatic refund required.`,
            detailsJson: {
              bookingNumber: booking.bookingNumber,
              conflictReason: activeDiscountConflict.reason,
              discountKind: activeDiscountConflict.kind,
              discountCode: activeDiscountConflict.code,
              guestStartUtc: booking.guestStartUtc.toISOString(),
              guestEndUtc: booking.guestEndUtc.toISOString(),
            },
            createdAt: now,
            updatedAt: now,
          },
        });

        return {
          outcome: "CONFLICT_REQUIRES_REFUND" as ConfirmBookingOutcome,
          booking: toBookingSummary(expiredBooking),
          suiteId: booking.suiteId,
          localDate,
          shouldRefresh: true,
        };
      }

      const updated = await tx.booking.update({
        where: { id: booking.id },
        data: { status: "CONFIRMED", updatedAt: now },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: "CONFIRMED",
          actorUserId: input.actorUserId ?? null,
          reason: input.reason ?? "PAYMENT_CONFIRMED",
          createdAt: now,
        },
      });

      await tx.calendarOutboxJob.create({
        data: {
          suiteId: booking.suiteId,
          bookingId: booking.id,
          operation: "CREATE",
          status: "PENDING",
          nextRetryAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });

      return {
        outcome: "CONFIRMED" as ConfirmBookingOutcome,
        booking: toBookingSummary(updated),
        suiteId: booking.suiteId,
        localDate,
        shouldRefresh: true,
      };
    }

    // Case B: Late payment after hold expired — attempt atomic re-acquire under GiST constraint
    // AND atomic discount re-debit. Use a PostgreSQL SAVEPOINT so either a 23P01 exclusion
    // violation OR a failed discount re-debit rolls back cleanly (releasing the slot and
    // preventing voucher/promo/referral double-spend) without aborting the outer transaction.
    let slotConflicted = false;
    let discountConflict: { reason: string; kind: DiscountKind; code: string } | null = null;
    await tx.$executeRaw`SAVEPOINT sp_late_reacquire`;
    try {
      const reactivated = await tx.$executeRaw`
        UPDATE "resource_allocations"
        SET "kind" = 'BOOKING'::"AllocationKind",
            "status" = 'ACTIVE'::"AllocationStatus",
            "expires_at_utc" = NULL,
            "updated_at" = ${now}
        WHERE "booking_id" = ${booking.id}
          AND "status" = 'EXPIRED'::"AllocationStatus"
      `;

      if (reactivated === 0) {
        await insertActiveAllocation(tx, {
          suiteId: booking.suiteId,
          kind: "BOOKING",
          guestStartUtc: booking.guestStartUtc,
          guestEndUtc: booking.guestEndUtc,
          effectiveStartUtc: booking.effectiveStartUtc,
          effectiveEndUtc: booking.effectiveEndUtc,
          bookingId: booking.id,
          createdByUserId: input.actorUserId ?? booking.customerId ?? null,
          now,
        });
      }

      const discountResult = await qualifyBookingDiscountInTx(tx, {
        bookingId: booking.id,
        now,
      });
      if (!discountResult.ok) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT sp_late_reacquire`;
        await tx.$executeRaw`RELEASE SAVEPOINT sp_late_reacquire`;
        discountConflict = {
          reason: discountResult.reason,
          kind: discountResult.kind,
          code: discountResult.code,
        };
      } else {
        await tx.$executeRaw`RELEASE SAVEPOINT sp_late_reacquire`;
      }
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT sp_late_reacquire`;
      await tx.$executeRaw`RELEASE SAVEPOINT sp_late_reacquire`;
      if (
        isPgExclusionViolation(error) ||
        (error instanceof ApiError && error.code === "SLOT_UNAVAILABLE")
      ) {
        slotConflicted = true;
      } else {
        throw error;
      }
    }

    if (slotConflicted || discountConflict) {
      const currentStatus: BookingStatus =
        booking.status === "PENDING_PAYMENT" ? "EXPIRED" : booking.status;

      const keptBooking =
        booking.status !== currentStatus
          ? await tx.booking.update({
              where: { id: booking.id },
              data: { status: currentStatus, updatedAt: now },
            })
          : booking;

      const conflictReason = discountConflict
        ? "LATE_PAYMENT_DISCOUNT_CONFLICT_REQUIRES_REFUND"
        : "LATE_PAYMENT_SLOT_CONFLICT_REQUIRES_REFUND";

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: currentStatus,
          actorUserId: input.actorUserId ?? null,
          reason: conflictReason,
          createdAt: now,
        },
      });

      await reverseBookingDiscountInTx(tx, {
        bookingId: booking.id,
        reason: conflictReason,
        refundPercent: 100,
        now,
      });

      await tx.bookingConflict.create({
        data: {
          suiteId: booking.suiteId,
          bookingId: booking.id,
          conflictType: "LATE_PAYMENT_SLOT_CONFLICT",
          severity: "CRITICAL",
          status: "OPEN",
          summary: discountConflict
            ? `Late payment for booking ${booking.bookingNumber} could not re-debit discount ${discountConflict.kind} ${discountConflict.code} (${discountConflict.reason}); automatic refund required.`
            : `Late payment for booking ${booking.bookingNumber} collided with another active allocation; automatic refund required.`,
          detailsJson: {
            bookingNumber: booking.bookingNumber,
            ...(discountConflict
              ? {
                  conflictReason: discountConflict.reason,
                  discountKind: discountConflict.kind,
                  discountCode: discountConflict.code,
                }
              : {}),
            guestStartUtc: booking.guestStartUtc.toISOString(),
            guestEndUtc: booking.guestEndUtc.toISOString(),
          },
          createdAt: now,
          updatedAt: now,
        },
      });

      return {
        outcome: "CONFLICT_REQUIRES_REFUND" as ConfirmBookingOutcome,
        booking: toBookingSummary(keptBooking),
        suiteId: booking.suiteId,
        localDate,
        shouldRefresh: false,
      };
    }

    const confirmed = await tx.booking.update({
      where: { id: booking.id },
      data: { status: "CONFIRMED", updatedAt: now },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: "CONFIRMED",
        actorUserId: input.actorUserId ?? null,
        reason: "LATE_PAYMENT_CONFIRMED_REACQUIRED",
        createdAt: now,
      },
    });

    await tx.calendarOutboxJob.create({
      data: {
        suiteId: booking.suiteId,
        bookingId: booking.id,
        operation: "CREATE",
        status: "PENDING",
        nextRetryAt: now,
        createdAt: now,
        updatedAt: now,
      },
    });

    return {
      outcome: "CONFIRMED_LATE_REACQUIRED" as ConfirmBookingOutcome,
      booking: toBookingSummary(confirmed),
      suiteId: booking.suiteId,
      localDate,
      shouldRefresh: true,
    };
  });

  if (txResult.shouldRefresh) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.suiteId,
      localDates: [txResult.localDate],
      now,
      client,
    });
  }

  return {
    outcome: txResult.outcome,
    booking: txResult.booking,
  };
}

export async function expirePendingBooking(input: {
  bookingId: string;
  reason?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<{ booking: BookingSummary; expired: boolean }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const txResult = await client.$transaction(async (tx) => {
    const initial = await tx.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, suiteId: true },
    });

    if (!initial) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    await acquireSuiteAdvisoryLock(tx, initial.suiteId);

    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      include: { suite: { include: { location: true } } },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const localDates = collectLocalDatesForInterval(
      booking.effectiveStartUtc,
      booking.effectiveEndUtc,
      booking.suite.location.timezone,
    );

    if (booking.status === "EXPIRED") {
      return {
        booking: toBookingSummary(booking),
        expired: false,
        suiteId: booking.suiteId,
        localDates,
      };
    }

    assertBookingTransition(booking.status, "EXPIRED");

    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: { status: "EXPIRED", updatedAt: now },
    });

    if (booking.holdId) {
      await tx.bookingHold.updateMany({
        where: { id: booking.holdId, status: "ACTIVE" },
        data: { status: "EXPIRED", releaseReason: input.reason ?? "PAYMENT_FAILED", updatedAt: now },
      });
    }

    await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'EXPIRED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "booking_id" = ${booking.id}
        AND "kind" = 'HOLD'::"AllocationKind"
        AND "status" = 'ACTIVE'::"AllocationStatus"
    `;

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: "EXPIRED",
        reason: input.reason ?? "PAYMENT_EXPIRED",
        createdAt: now,
      },
    });

    await reverseBookingDiscountInTx(tx, {
      bookingId: booking.id,
      reason: input.reason ?? "PAYMENT_EXPIRED",
      refundPercent: 100,
      now,
    });

    return {
      booking: toBookingSummary(updated),
      expired: true,
      suiteId: booking.suiteId,
      localDates,
    };
  });

  if (txResult.expired) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.suiteId,
      localDates: txResult.localDates,
      now,
      client,
    });
  }

  return { booking: txResult.booking, expired: txResult.expired };
}

export interface CreateManualBookingInput {
  suiteId: string;
  partnerOrgId: string;
  actorUserId: string;
  guestStartUtc: Date;
  guestEndUtc: Date;
  guestCount: number;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  idempotencyKey?: string;
  notes?: string | null;
  now?: Date;
  client?: PrismaClient;
}

export async function createManualBooking(
  input: CreateManualBookingInput,
): Promise<BookingSummary> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const idempotencyKey = input.idempotencyKey ?? `manual_${crypto.randomUUID()}`;

  const txResult = await client.$transaction(async (tx) => {
    const suite = await tx.suite.findUnique({
      where: { id: input.suiteId },
      include: { location: true },
    });

    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    if (suite.location.partnerOrgId !== input.partnerOrgId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Je hebt geen toegang om handmatige boekingen aan te maken voor deze suite.",
      );
    }

    await acquireSuiteAdvisoryLock(tx, suite.id);
    await expireStaleHoldsForSuite(tx, suite.id, now);

    const validated = await validateSuiteSlotPolicy(tx, {
      suiteId: suite.id,
      guestStartUtc: input.guestStartUtc,
      guestEndUtc: input.guestEndUtc,
      now,
      skipLeadTimeCheck: true,
    });

    const pricing = calculateSuiteQuote({
      suite: validated.suite,
      durationOptions: validated.suite.durationOptions,
      durationMins: validated.durationMins,
      guestCount: input.guestCount,
    });

    const cancellationPolicy = buildCancellationPolicySnapshot(
      validated.suite.location.cancellationPolicyType,
      validated.suite.location.cancellationPolicyJson,
    );

    const booking = await tx.booking.create({
      data: {
        bookingNumber: generateBookingNumber(now),
        locationId: validated.suite.locationId,
        partnerOrgId: validated.suite.location.partnerOrgId,
        suiteId: validated.suite.id,
        customerName: input.customerName.trim(),
        customerEmail: input.customerEmail.trim().toLowerCase(),
        customerPhone: input.customerPhone?.trim() ?? null,
        guestStartUtc: input.guestStartUtc,
        guestEndUtc: input.guestEndUtc,
        effectiveStartUtc: validated.effectiveStartUtc,
        effectiveEndUtc: validated.effectiveEndUtc,
        durationMins: validated.durationMins,
        guestCount: input.guestCount,
        source: "PARTNER_MANUAL",
        status: "CONFIRMED",
        subtotalCents: pricing.subtotalCents,
        extrasCents: pricing.extrasCents,
        discountCents: pricing.discountCents,
        vatCents: pricing.vatCents,
        totalCents: pricing.totalCents,
        cancellationPolicySnapshotJson:
          cancellationPolicy as unknown as Prisma.InputJsonValue,
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
      },
    });

    await insertActiveAllocation(tx, {
      suiteId: validated.suite.id,
      kind: "BOOKING",
      guestStartUtc: input.guestStartUtc,
      guestEndUtc: input.guestEndUtc,
      effectiveStartUtc: validated.effectiveStartUtc,
      effectiveEndUtc: validated.effectiveEndUtc,
      bookingId: booking.id,
      createdByUserId: input.actorUserId,
      now,
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: null,
        toStatus: "CONFIRMED",
        actorUserId: input.actorUserId,
        reason: input.notes?.trim()
          ? `PARTNER_MANUAL_BOOKING: ${input.notes.trim()}`
          : "PARTNER_MANUAL_BOOKING",
        createdAt: now,
      },
    });

    await tx.calendarOutboxJob.create({
      data: {
        suiteId: validated.suite.id,
        bookingId: booking.id,
        operation: "CREATE",
        status: "PENDING",
        nextRetryAt: now,
        createdAt: now,
        updatedAt: now,
      },
    });

    return {
      booking: toBookingSummary(booking),
      suiteId: validated.suite.id,
      localDate: validated.localDate,
    };
  });

  await recomputeSuiteDailyAvailability({
    suiteId: txResult.suiteId,
    localDates: [txResult.localDate],
    now,
    client,
  });

  return txResult.booking;
}

export interface CancelBookingInput {
  bookingId: string;
  cancelledBy: "CUSTOMER" | "PARTNER" | "ADMIN";
  actorUserId?: string | null;
  partnerOrgId?: string | null;
  reason?: string | null;
  now?: Date;
  client?: PrismaClient;
}

export async function cancelBooking(input: CancelBookingInput): Promise<{
  booking: BookingSummary;
  refundDecision: CancellationRefundDecision;
}> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const targetStatus: BookingStatus =
    input.cancelledBy === "CUSTOMER"
      ? "CANCELLED_BY_CUSTOMER"
      : input.cancelledBy === "PARTNER"
        ? "CANCELLED_BY_PARTNER"
        : "CANCELLED_BY_ADMIN";

  const txResult = await client.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      include: { suite: { include: { location: true } } },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    if (input.cancelledBy === "CUSTOMER") {
      if (booking.customerId !== null) {
        if (!input.actorUserId || booking.customerId !== input.actorUserId) {
          throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet annuleren.");
        }
      } else if (input.actorUserId) {
        throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet annuleren.");
      }
    }

    if (
      input.cancelledBy === "PARTNER" &&
      (!input.partnerOrgId ||
        booking.suite.location.partnerOrgId !== input.partnerOrgId ||
        booking.partnerOrgId !== input.partnerOrgId)
    ) {
      throw new ApiError(403, "FORBIDDEN", "Deze boeking hoort niet bij jouw partnerorganisatie.");
    }

    assertBookingTransition(booking.status, targetStatus);
    await acquireSuiteAdvisoryLock(tx, booking.suiteId);

    const policy =
      booking.cancellationPolicySnapshotJson as unknown as CancellationPolicySnapshot;
    const refundDecision = evaluateCancellationRefund({
      policy,
      totalCents: booking.totalCents,
      guestStartUtc: booking.guestStartUtc,
      cancelledBy: input.cancelledBy,
      now,
    });

    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: targetStatus,
        updatedAt: now,
      },
    });

    await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'RELEASED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "booking_id" = ${booking.id}
        AND "status" = 'ACTIVE'::"AllocationStatus"
    `;

    if (booking.holdId) {
      await tx.bookingHold.updateMany({
        where: { id: booking.holdId, status: "ACTIVE" },
        data: { status: "RELEASED", releaseReason: "BOOKING_CANCELLED", updatedAt: now },
      });
    }

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: targetStatus,
        actorUserId: input.actorUserId ?? null,
        reason: input.reason?.trim() ?? `CANCELLED_${input.cancelledBy}`,
        createdAt: now,
      },
    });

    const discountReversalPercent =
      booking.status === "PENDING_PAYMENT" ? 100 : refundDecision.refundPercent;
    if (discountReversalPercent > 0) {
      await reverseBookingDiscountInTx(tx, {
        bookingId: booking.id,
        reason: input.reason?.trim() ?? `CANCELLED_${input.cancelledBy}`,
        refundPercent: discountReversalPercent,
        now,
      });
    }

    if (booking.status === "CONFIRMED") {
      await tx.calendarOutboxJob.create({
        data: {
          suiteId: booking.suiteId,
          bookingId: booking.id,
          operation: "DELETE",
          status: "PENDING",
          nextRetryAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });
    }

    return {
      booking: toBookingSummary(updated),
      refundDecision,
      suiteId: booking.suiteId,
      localDate: utcToLocalDateString(booking.guestStartUtc, booking.suite.location.timezone),
    };
  });

  await recomputeSuiteDailyAvailability({
    suiteId: txResult.suiteId,
    localDates: [txResult.localDate],
    now,
    client,
  });

  return {
    booking: txResult.booking,
    refundDecision: txResult.refundDecision,
  };
}

export interface RescheduleBookingInput {
  bookingId: string;
  newGuestStartUtc: Date;
  newGuestEndUtc: Date;
  newSuiteId?: string;
  actorRole: "CUSTOMER" | "PARTNER" | "ADMIN";
  actorUserId?: string | null;
  partnerOrgId?: string | null;
  reason?: string | null;
  now?: Date;
  client?: PrismaClient;
}

/**
 * Atomically reschedules a CONFIRMED booking within a single PostgreSQL transaction.
 * Updates the active `resource_allocations` row IN PLACE so that any GiST exclusion
 * collision (`23P01`) rolls back cleanly, leaving the original booking & slot intact.
 */
export async function rescheduleBooking(
  input: RescheduleBookingInput,
): Promise<{ booking: BookingSummary; priceDeltaCents: number }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const txResult = await client.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      include: { suite: { include: { location: true } } },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    if (booking.status !== "CONFIRMED") {
      throw new ApiError(
        409,
        "INVALID_STATE_TRANSITION",
        "Alleen bevestigde boekingen kunnen worden verplaatst.",
      );
    }

    if (input.actorRole === "CUSTOMER") {
      if (booking.customerId !== null) {
        if (!input.actorUserId || booking.customerId !== input.actorUserId) {
          throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet verplaatsen.");
        }
      } else if (input.actorUserId) {
        throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet verplaatsen.");
      }
    }

    if (
      input.actorRole === "PARTNER" &&
      (!input.partnerOrgId ||
        booking.suite.location.partnerOrgId !== input.partnerOrgId ||
        booking.partnerOrgId !== input.partnerOrgId)
    ) {
      throw new ApiError(403, "FORBIDDEN", "Deze boeking hoort niet bij jouw partnerorganisatie.");
    }

    const targetSuiteId = input.newSuiteId ?? booking.suiteId;

    await acquireMultiSuiteAdvisoryLocks(tx, [booking.suiteId, targetSuiteId]);
    await expireStaleHoldsForSuite(tx, targetSuiteId, now);

    const validated = await validateSuiteSlotPolicy(tx, {
      suiteId: targetSuiteId,
      guestStartUtc: input.newGuestStartUtc,
      guestEndUtc: input.newGuestEndUtc,
      now,
      skipLeadTimeCheck: input.actorRole !== "CUSTOMER",
    });

    if (
      validated.suite.locationId !== booking.locationId ||
      validated.suite.location.partnerOrgId !== booking.partnerOrgId
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Verplaatsen kan alleen binnen dezelfde locatie.",
      );
    }

    const newPricing = calculateSuiteQuote({
      suite: validated.suite,
      durationOptions: validated.suite.durationOptions,
      durationMins: validated.durationMins,
      guestCount: booking.guestCount,
      extrasCents: booking.extrasCents,
      discountCents: booking.discountCents,
    });

    try {
      const updatedRows = await tx.$executeRaw`
        UPDATE "resource_allocations"
        SET "suite_id" = ${targetSuiteId},
            "guest_start_utc" = ${input.newGuestStartUtc},
            "guest_end_utc" = ${input.newGuestEndUtc},
            "occupied_range" = tstzrange(${validated.effectiveStartUtc}::timestamptz, ${validated.effectiveEndUtc}::timestamptz, '[)'),
            "updated_at" = ${now}
        WHERE "booking_id" = ${booking.id}
          AND "status" = 'ACTIVE'::"AllocationStatus"
      `;

      if (updatedRows === 0) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Geen actieve tijdslot-allocatie gevonden voor deze boeking.",
        );
      }
    } catch (error) {
      if (isPgExclusionViolation(error)) {
        throw new ApiError(
          409,
          "SLOT_UNAVAILABLE",
          "Het nieuwe tijdslot is niet beschikbaar. Je oorspronkelijke boeking blijft ongewijzigd.",
        );
      }
      throw error;
    }

    const updatedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        suiteId: targetSuiteId,
        guestStartUtc: input.newGuestStartUtc,
        guestEndUtc: input.newGuestEndUtc,
        effectiveStartUtc: validated.effectiveStartUtc,
        effectiveEndUtc: validated.effectiveEndUtc,
        durationMins: validated.durationMins,
        subtotalCents: newPricing.subtotalCents,
        vatCents: newPricing.vatCents,
        totalCents: newPricing.totalCents,
        updatedAt: now,
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: "CONFIRMED",
        toStatus: "CONFIRMED",
        actorUserId: input.actorUserId ?? null,
        reason: input.reason?.trim() ?? "BOOKING_RESCHEDULED",
        createdAt: now,
      },
    });

    if (targetSuiteId === booking.suiteId) {
      await tx.calendarOutboxJob.create({
        data: {
          suiteId: targetSuiteId,
          bookingId: booking.id,
          operation: "UPDATE",
          status: "PENDING",
          nextRetryAt: now,
          createdAt: now,
          updatedAt: now,
        },
      });
    } else {
      await tx.calendarOutboxJob.createMany({
        data: [
          {
            suiteId: booking.suiteId,
            bookingId: booking.id,
            operation: "DELETE",
            status: "PENDING",
            nextRetryAt: now,
            createdAt: now,
            updatedAt: now,
          },
          {
            suiteId: targetSuiteId,
            bookingId: booking.id,
            operation: "CREATE",
            status: "PENDING",
            nextRetryAt: now,
            createdAt: now,
            updatedAt: now,
          },
        ],
      });
    }

    const oldDate = utcToLocalDateString(
      booking.guestStartUtc,
      booking.suite.location.timezone,
    );

    return {
      booking: toBookingSummary(updatedBooking),
      priceDeltaCents: newPricing.totalCents - booking.totalCents,
      oldSuiteId: booking.suiteId,
      oldDate,
      newSuiteId: targetSuiteId,
      newDate: validated.localDate,
    };
  });

  if (txResult.oldSuiteId === txResult.newSuiteId) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.oldSuiteId,
      localDates: [txResult.oldDate, txResult.newDate],
      now,
      client,
    });
  } else {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.oldSuiteId,
      localDates: [txResult.oldDate],
      now,
      client,
    });
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.newSuiteId,
      localDates: [txResult.newDate],
      now,
      client,
    });
  }

  return {
    booking: txResult.booking,
    priceDeltaCents: txResult.priceDeltaCents,
  };
}
