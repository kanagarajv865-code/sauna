import {
  prisma,
  type DiscountKind,
  type DiscountRedemptionStatus,
  type Prisma,
  type PrismaClient,
  type PromoDiscountType,
  type VoucherStatus,
} from "@privesauna/db";
import { ApiError, roundHalfUp } from "@privesauna/shared";

export type DiscountDbClient = PrismaClient | Prisma.TransactionClient;

export interface PromoDiscountCalculation {
  eligible: boolean;
  discountCents: number;
  finalCents: number;
  reason?: string;
}

export function computePromoDiscount(input: {
  subtotalCents: number;
  discountType: PromoDiscountType;
  value: number;
  minSubtotalCents: number;
}): PromoDiscountCalculation {
  const subtotal = Number.isFinite(input.subtotalCents)
    ? Math.max(0, roundHalfUp(input.subtotalCents))
    : 0;
  const minSubtotal = Number.isFinite(input.minSubtotalCents)
    ? Math.max(0, roundHalfUp(input.minSubtotalCents))
    : 0;

  if (subtotal < minSubtotal) {
    return {
      eligible: false,
      discountCents: 0,
      finalCents: subtotal,
      reason: `Minimaal bestedingsbedrag is €${(minSubtotal / 100).toFixed(2).replace(".", ",")}.`,
    };
  }

  const rawValue = Number.isFinite(input.value) ? Math.max(0, Math.round(input.value)) : 0;
  const rawDiscount =
    input.discountType === "PERCENT_BPS"
      ? roundHalfUp((subtotal * Math.min(10_000, rawValue)) / 10_000)
      : rawValue;

  const discountCents = Math.min(subtotal, Math.max(0, rawDiscount));
  return {
    eligible: true,
    discountCents,
    finalCents: Math.max(0, subtotal - discountCents),
  };
}

export function resolveEffectiveVoucherStatus(
  voucher: {
    status: VoucherStatus;
    remainingAmountCents: number;
    expiresAt: Date;
  },
  now: Date = new Date(),
): VoucherStatus {
  if (voucher.status === "CANCELLED") return "CANCELLED";
  if (voucher.status === "EXPIRED") return "EXPIRED";
  if (voucher.status === "ACTIVE" && voucher.expiresAt <= now) return "EXPIRED";
  if (voucher.status === "REDEEMED" || voucher.remainingAmountCents <= 0) return "REDEEMED";
  return "ACTIVE";
}

export function computeVoucherRestorationCents(input: {
  discountCents: number;
  refundPercent: number;
}): number {
  const discount = Math.max(0, Math.round(input.discountCents));
  const pct = Math.min(100, Math.max(0, input.refundPercent));
  if (discount === 0 || pct === 0) return 0;
  if (pct === 100) return discount;
  return roundHalfUp((discount * pct) / 100);
}

export interface ValidateDiscountCodeInput {
  code: string;
  subtotalCents: number;
  partnerOrgId?: string | null;
  customerEmail?: string | null;
  customerUserId?: string | null;
  now?: Date;
  client?: DiscountDbClient;
}

export interface ValidatedDiscount {
  kind: DiscountKind;
  code: string;
  description: string;
  discountCents: number;
  finalCents: number;
  remainingAfterCents?: number;
  promoCodeId?: string;
  giftVoucherId?: string;
  referralCodeId?: string;
}

export async function validateDiscountCode(
  input: ValidateDiscountCodeInput,
): Promise<ValidatedDiscount> {
  const db = input.client ?? prisma;
  const now = input.now ?? new Date();
  const normalizedCode = input.code.trim().toUpperCase();
  const subtotalCents = Math.max(0, roundHalfUp(input.subtotalCents));

  if (normalizedCode.length < 3 || normalizedCode.length > 48) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige kortingscode.");
  }

  // 1. Promo code
  const promo = await db.promoCode.findUnique({ where: { code: normalizedCode } });
  if (promo) {
    if (!promo.isActive) {
      throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is niet meer actief.");
    }
    if (promo.validFrom > now) {
      throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is nog niet geldig.");
    }
    if (promo.validTo && promo.validTo <= now) {
      throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is verlopen.");
    }
    if (promo.maxRedemptions !== null && promo.redemptionCount >= promo.maxRedemptions) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Deze kortingscode is al het maximale aantal keer gebruikt.",
      );
    }
    if (promo.partnerOrgId && promo.partnerOrgId !== input.partnerOrgId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Deze kortingscode is niet geldig voor deze locatie.",
      );
    }

    const calc = computePromoDiscount({
      subtotalCents,
      discountType: promo.discountType,
      value: promo.value,
      minSubtotalCents: promo.minSubtotalCents,
    });
    if (!calc.eligible) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        calc.reason ?? "Bestelling voldoet niet aan de voorwaarden.",
      );
    }

    return {
      kind: "PROMO",
      code: promo.code,
      description: promo.description ?? "Kortingscode toegepast",
      discountCents: calc.discountCents,
      finalCents: calc.finalCents,
      promoCodeId: promo.id,
    };
  }

  // 2. Gift voucher
  const voucher = await db.giftVoucher.findUnique({ where: { code: normalizedCode } });
  if (voucher) {
    const effectiveStatus = resolveEffectiveVoucherStatus(voucher, now);
    if (effectiveStatus === "EXPIRED") {
      throw new ApiError(400, "VALIDATION_ERROR", "Deze cadeaubon is verlopen.");
    }
    if (effectiveStatus === "CANCELLED") {
      throw new ApiError(400, "VALIDATION_ERROR", "Deze cadeaubon is geannuleerd.");
    }
    if (effectiveStatus !== "ACTIVE" || voucher.remainingAmountCents <= 0) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Deze cadeaubon heeft geen openstaand saldo meer.",
      );
    }

    const discountCents = Math.min(subtotalCents, voucher.remainingAmountCents);
    return {
      kind: "VOUCHER",
      code: voucher.code,
      description: "EigenSauna cadeaubon",
      discountCents,
      finalCents: Math.max(0, subtotalCents - discountCents),
      remainingAfterCents: voucher.remainingAmountCents - discountCents,
      giftVoucherId: voucher.id,
    };
  }

  // 3. Referral code
  const referral = await db.referralCode.findUnique({ where: { code: normalizedCode } });
  if (referral) {
    if (!referral.isActive) {
      throw new ApiError(400, "VALIDATION_ERROR", "Deze vriendencode is niet meer actief.");
    }

    const normalizedEmail = input.customerEmail?.trim().toLowerCase() || null;

    if (
      (normalizedEmail && referral.ownerEmail.toLowerCase() === normalizedEmail) ||
      (input.customerUserId &&
        referral.ownerUserId &&
        referral.ownerUserId === input.customerUserId)
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Je kunt je eigen vriendencode niet voor jezelf gebruiken.",
      );
    }

    if (normalizedEmail) {
      const existingAttributions = await db.referralAttribution.findMany({
        where: { referredEmail: normalizedEmail },
        select: {
          referralCodeId: true,
          status: true,
          bookingId: true,
        },
      });

      const alreadyUsed = existingAttributions.some(
        (attr) =>
          attr.status === "QUALIFIED" ||
          attr.status === "REWARDED" ||
          attr.bookingId !== null,
      );
      if (alreadyUsed) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Je hebt al eerder een vriendenkorting gebruikt.",
        );
      }

      const expiredForThisCode = existingAttributions.some(
        (attr) => attr.referralCodeId === referral.id && attr.status === "EXPIRED",
      );
      if (expiredForThisCode) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze vriendenkorting is verlopen.");
      }

      const priorBooking = await db.booking.findFirst({
        where: {
          status: { in: ["CONFIRMED", "COMPLETED"] },
          OR: [
            { customerEmail: normalizedEmail },
            ...(input.customerUserId ? [{ customerId: input.customerUserId }] : []),
          ],
        },
        select: { id: true },
      });
      if (priorBooking) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Vriendenkorting is alleen geldig op je eerste boeking.",
        );
      }
    } else if (input.customerUserId) {
      const priorBooking = await db.booking.findFirst({
        where: {
          status: { in: ["CONFIRMED", "COMPLETED"] },
          customerId: input.customerUserId,
        },
        select: { id: true },
      });
      if (priorBooking) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Vriendenkorting is alleen geldig op je eerste boeking.",
        );
      }
    }

    const discountCents = Math.min(subtotalCents, Math.max(0, referral.friendRewardCents));
    return {
      kind: "REFERRAL",
      code: referral.code,
      description: `Vriendenkorting van ${referral.ownerName}`,
      discountCents,
      finalCents: Math.max(0, subtotalCents - discountCents),
      referralCodeId: referral.id,
    };
  }

  throw new ApiError(404, "NOT_FOUND", "Onbekende kortings-, cadeaubon- of vriendencode.");
}

export interface ReservedDiscountHandle {
  validated: ValidatedDiscount;
  normalizedEmail: string;
}

/**
 * Validates and atomically reserves a promo, voucher, or referral inside an open
 * booking creation transaction before the Booking row is inserted.
 */
export async function reserveDiscountInTx(
  tx: Prisma.TransactionClient,
  input: {
    code: string;
    subtotalCents: number;
    partnerOrgId: string;
    customerEmail: string;
    customerUserId?: string | null;
    now: Date;
  },
): Promise<ReservedDiscountHandle> {
  const normalizedEmail = input.customerEmail.trim().toLowerCase();

  // First read and validate without side effects.
  let validated = await validateDiscountCode({
    code: input.code,
    subtotalCents: input.subtotalCents,
    partnerOrgId: input.partnerOrgId,
    customerEmail: normalizedEmail,
    customerUserId: input.customerUserId ?? null,
    now: input.now,
    client: tx,
  });

  if (validated.kind === "PROMO" && validated.promoCodeId) {
    const updated = await tx.$executeRaw`
      UPDATE "promo_codes"
      SET "redemption_count" = "redemption_count" + 1,
          "updated_at" = ${input.now}
      WHERE "id" = ${validated.promoCodeId}
        AND "is_active" = true
        AND "valid_from" <= ${input.now}
        AND ("valid_to" IS NULL OR "valid_to" > ${input.now})
        AND ("max_redemptions" IS NULL OR "redemption_count" < "max_redemptions")
    `;
    if (updated !== 1) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Deze kortingscode is niet meer beschikbaar of volledig verbruikt.",
      );
    }
  } else if (validated.kind === "VOUCHER" && validated.giftVoucherId) {
    const updated = await tx.$executeRaw`
      UPDATE "gift_vouchers"
      SET "remaining_amount_cents" = "remaining_amount_cents" - ${validated.discountCents},
          "status" = CASE
            WHEN "remaining_amount_cents" - ${validated.discountCents} <= 0 THEN 'REDEEMED'::"VoucherStatus"
            ELSE 'ACTIVE'::"VoucherStatus"
          END,
          "updated_at" = ${input.now}
      WHERE "id" = ${validated.giftVoucherId}
        AND "status" = 'ACTIVE'::"VoucherStatus"
        AND "expires_at" > ${input.now}
        AND "remaining_amount_cents" >= ${validated.discountCents}
    `;
    if (updated !== 1) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Deze cadeaubon heeft onvoldoende saldo of is zojuist verbruikt.",
      );
    }
  } else if (validated.kind === "REFERRAL" && validated.referralCodeId) {
    // Serialize concurrent referral redemptions for the same customer email.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('referral:' || ${normalizedEmail}))`;

    // Re-validate under the advisory lock so concurrent checkout attempts cannot double-claim.
    validated = await validateDiscountCode({
      code: input.code,
      subtotalCents: input.subtotalCents,
      partnerOrgId: input.partnerOrgId,
      customerEmail: normalizedEmail,
      customerUserId: input.customerUserId ?? null,
      now: input.now,
      client: tx,
    });
  }

  return { validated, normalizedEmail };
}

/**
 * Links the reserved discount to the newly created booking row inside the same tx.
 */
export async function recordBookingDiscountRedemptionInTx(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    customerName: string;
    reserved: ReservedDiscountHandle;
    immediatelyConfirmed: boolean;
    now: Date;
  },
): Promise<{
  kind: DiscountKind;
  code: string;
  discountCents: number;
}> {
  const { validated, normalizedEmail } = input.reserved;
  let referralAttributionId: string | null = null;

  if (validated.kind === "REFERRAL" && validated.referralCodeId) {
    const referralCode = await tx.referralCode.findUnique({
      where: { id: validated.referralCodeId },
      select: { id: true, friendRewardCents: true },
    });

    const attr = await tx.referralAttribution.upsert({
      where: {
        referralCodeId_referredEmail: {
          referralCodeId: validated.referralCodeId,
          referredEmail: normalizedEmail,
        },
      },
      create: {
        referralCodeId: validated.referralCodeId,
        referredEmail: normalizedEmail,
        referredName: input.customerName.trim(),
        rewardCents: referralCode?.friendRewardCents ?? validated.discountCents,
        bookingId: input.bookingId,
        status: input.immediatelyConfirmed ? "QUALIFIED" : "PENDING",
        qualifiedAt: input.immediatelyConfirmed ? input.now : null,
        createdAt: input.now,
      },
      update: {
        referredName: input.customerName.trim(),
        bookingId: input.bookingId,
        status: input.immediatelyConfirmed ? "QUALIFIED" : "PENDING",
        qualifiedAt: input.immediatelyConfirmed ? input.now : null,
      },
    });
    referralAttributionId = attr.id;
  }

  await tx.bookingDiscountRedemption.create({
    data: {
      bookingId: input.bookingId,
      kind: validated.kind,
      code: validated.code,
      discountCents: validated.discountCents,
      status: input.immediatelyConfirmed ? "QUALIFIED" : "APPLIED",
      promoCodeId: validated.promoCodeId ?? null,
      giftVoucherId: validated.giftVoucherId ?? null,
      referralCodeId: validated.referralCodeId ?? null,
      referralAttributionId,
      createdAt: input.now,
      updatedAt: input.now,
    },
  });

  return {
    kind: validated.kind,
    code: validated.code,
    discountCents: validated.discountCents,
  };
}

export type QualifyBookingDiscountResult =
  | { ok: true; redebited: boolean }
  | {
      ok: false;
      reason: string;
      kind: DiscountKind;
      code: string;
    };

export interface ReverseBookingDiscountResult {
  reversed: boolean;
  status: DiscountRedemptionStatus | null;
  voucherRestoredCents: number;
}

/**
 * Transitions a booking's discount redemption to QUALIFIED upon booking confirmation
 * (and qualifies any linked ReferralAttribution). If the redemption was previously
 * reversed due to hold expiry before a late payment re-acquired the slot, performs
 * an atomic re-debit under a row lock. Returns `{ ok: false, ... }` without mutating
 * balances or marking the discount qualified when re-debit cannot be satisfied so the
 * caller can abort confirmation and trigger an automatic refund instead of double-spending.
 */
export async function qualifyBookingDiscountInTx(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    now: Date;
  },
): Promise<QualifyBookingDiscountResult> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "booking_discount_redemptions"
    WHERE "booking_id" = ${input.bookingId}
    FOR UPDATE
  `;
  if (locked.length === 0) {
    return { ok: true, redebited: false };
  }

  const redemption = await tx.bookingDiscountRedemption.findUnique({
    where: { bookingId: input.bookingId },
  });
  if (!redemption || redemption.status === "QUALIFIED") {
    return { ok: true, redebited: false };
  }

  if (redemption.status === "APPLIED") {
    await tx.bookingDiscountRedemption.updateMany({
      where: { id: redemption.id, status: "APPLIED" },
      data: { status: "QUALIFIED", updatedAt: input.now },
    });

    if (redemption.kind === "REFERRAL" && redemption.referralAttributionId) {
      await tx.referralAttribution.updateMany({
        where: {
          id: redemption.referralAttributionId,
          status: "PENDING",
        },
        data: {
          bookingId: input.bookingId,
          status: "QUALIFIED",
          qualifiedAt: input.now,
        },
      });
    }
    return { ok: true, redebited: false };
  }

  if (redemption.status === "PARTIALLY_REVERSED") {
    return {
      ok: false,
      reason: "DISCOUNT_ALREADY_PARTIALLY_REVERSED",
      kind: redemption.kind,
      code: redemption.code,
    };
  }

  // Redemption was REVERSED (e.g. hold expired before late payment re-acquired the slot).
  // Atomically re-debit with full validity checks; never silently confirm on failure.
  if (redemption.kind === "PROMO") {
    if (!redemption.promoCodeId) {
      return {
        ok: false,
        reason: "PROMO_REFERENCE_MISSING",
        kind: "PROMO",
        code: redemption.code,
      };
    }
    const updated = await tx.$executeRaw`
      UPDATE "promo_codes"
      SET "redemption_count" = "redemption_count" + 1,
          "updated_at" = ${input.now}
      WHERE "id" = ${redemption.promoCodeId}
        AND "is_active" = true
        AND "valid_from" <= ${input.now}
        AND ("valid_to" IS NULL OR "valid_to" > ${input.now})
        AND ("max_redemptions" IS NULL OR "redemption_count" < "max_redemptions")
    `;
    if (updated !== 1) {
      return {
        ok: false,
        reason: "PROMO_REDEBIT_UNAVAILABLE",
        kind: "PROMO",
        code: redemption.code,
      };
    }
  } else if (redemption.kind === "VOUCHER") {
    if (!redemption.giftVoucherId) {
      return {
        ok: false,
        reason: "VOUCHER_REFERENCE_MISSING",
        kind: "VOUCHER",
        code: redemption.code,
      };
    }
    const updated = await tx.$executeRaw`
      UPDATE "gift_vouchers"
      SET "remaining_amount_cents" = "remaining_amount_cents" - ${redemption.discountCents},
          "status" = CASE
            WHEN "remaining_amount_cents" - ${redemption.discountCents} <= 0 THEN 'REDEEMED'::"VoucherStatus"
            ELSE 'ACTIVE'::"VoucherStatus"
          END,
          "updated_at" = ${input.now}
      WHERE "id" = ${redemption.giftVoucherId}
        AND "status" = 'ACTIVE'::"VoucherStatus"
        AND "expires_at" > ${input.now}
        AND "remaining_amount_cents" >= ${redemption.discountCents}
    `;
    if (updated !== 1) {
      return {
        ok: false,
        reason: "VOUCHER_REDEBIT_INSUFFICIENT_OR_EXPIRED",
        kind: "VOUCHER",
        code: redemption.code,
      };
    }
  } else if (redemption.kind === "REFERRAL") {
    if (!redemption.referralAttributionId || !redemption.referralCodeId) {
      return {
        ok: false,
        reason: "REFERRAL_REFERENCE_MISSING",
        kind: "REFERRAL",
        code: redemption.code,
      };
    }

    const [attribution, referralCode, booking] = await Promise.all([
      tx.referralAttribution.findUnique({
        where: { id: redemption.referralAttributionId },
        select: { id: true, referredEmail: true },
      }),
      tx.referralCode.findUnique({
        where: { id: redemption.referralCodeId },
        select: { id: true, isActive: true },
      }),
      tx.booking.findUnique({
        where: { id: input.bookingId },
        select: { customerId: true, customerEmail: true },
      }),
    ]);

    if (!attribution || !referralCode || !referralCode.isActive) {
      return {
        ok: false,
        reason: "REFERRAL_CODE_INACTIVE",
        kind: "REFERRAL",
        code: redemption.code,
      };
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('referral:' || ${attribution.referredEmail}))`;

    const conflictingAttribution = await tx.referralAttribution.findFirst({
      where: {
        referredEmail: attribution.referredEmail,
        OR: [
          { status: { in: ["QUALIFIED", "REWARDED"] } },
          { bookingId: { not: null } },
        ],
      },
      select: { id: true },
    });
    if (conflictingAttribution) {
      return {
        ok: false,
        reason: "REFERRAL_ALREADY_CONSUMED",
        kind: "REFERRAL",
        code: redemption.code,
      };
    }

    const priorConfirmedBooking = await tx.booking.findFirst({
      where: {
        id: { not: input.bookingId },
        status: { in: ["CONFIRMED", "COMPLETED"] },
        OR: [
          { customerEmail: attribution.referredEmail },
          ...(booking?.customerId ? [{ customerId: booking.customerId }] : []),
        ],
      },
      select: { id: true },
    });
    if (priorConfirmedBooking) {
      return {
        ok: false,
        reason: "REFERRAL_FIRST_BOOKING_ALREADY_COMPLETED",
        kind: "REFERRAL",
        code: redemption.code,
      };
    }

    const updated = await tx.referralAttribution.updateMany({
      where: {
        id: redemption.referralAttributionId,
        bookingId: null,
        status: "PENDING",
      },
      data: {
        bookingId: input.bookingId,
        status: "QUALIFIED",
        qualifiedAt: input.now,
      },
    });
    if (updated.count !== 1) {
      return {
        ok: false,
        reason: "REFERRAL_REDEBIT_CONFLICT",
        kind: "REFERRAL",
        code: redemption.code,
      };
    }
  }

  const transitioned = await tx.bookingDiscountRedemption.updateMany({
    where: { id: redemption.id, status: "REVERSED" },
    data: {
      status: "QUALIFIED",
      reversedAt: null,
      reversalReason: null,
      restoredCents: 0,
      updatedAt: input.now,
    },
  });

  if (transitioned.count !== 1) {
    return {
      ok: false,
      reason: "DISCOUNT_REDEMPTION_STATE_CONFLICT",
      kind: redemption.kind,
      code: redemption.code,
    };
  }

  return { ok: true, redebited: true };
}

/**
 * Idempotently reverses a booking's discount redemption when a booking expires,
 * conflicts on late payment, or is cancelled with a refund (> 0%).
 *
 * Status transitions stay strictly consistent with what was actually reversed:
 * - PROMO / REFERRAL: only reversed on full refund (>= 100%); on partial refund
 *   (0 < refundPercent < 100) the discount remains consumed and status stays unchanged.
 * - VOUCHER: restores proportionally; transitions to `REVERSED` on full restoration
 *   or `PARTIALLY_REVERSED` (recording `restoredCents`) on partial restoration.
 */
export async function reverseBookingDiscountInTx(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    reason: string;
    refundPercent?: number;
    now: Date;
  },
): Promise<ReverseBookingDiscountResult> {
  const refundPercent = input.refundPercent ?? 100;
  if (refundPercent <= 0) {
    return { reversed: false, status: null, voucherRestoredCents: 0 };
  }

  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "booking_discount_redemptions"
    WHERE "booking_id" = ${input.bookingId}
    FOR UPDATE
  `;
  if (locked.length === 0) {
    return { reversed: false, status: null, voucherRestoredCents: 0 };
  }

  const redemption = await tx.bookingDiscountRedemption.findUnique({
    where: { bookingId: input.bookingId },
  });
  if (
    !redemption ||
    redemption.status === "REVERSED" ||
    redemption.status === "PARTIALLY_REVERSED"
  ) {
    return {
      reversed: false,
      status: redemption?.status ?? null,
      voucherRestoredCents: 0,
    };
  }

  if (redemption.kind === "PROMO") {
    if (refundPercent < 100) {
      return {
        reversed: false,
        status: redemption.status,
        voucherRestoredCents: 0,
      };
    }

    const claimed = await tx.bookingDiscountRedemption.updateMany({
      where: {
        id: redemption.id,
        status: { in: ["APPLIED", "QUALIFIED"] },
      },
      data: {
        status: "REVERSED",
        reversedAt: input.now,
        reversalReason: input.reason,
        restoredCents: redemption.discountCents,
        updatedAt: input.now,
      },
    });
    if (claimed.count === 0) {
      return {
        reversed: false,
        status: redemption.status,
        voucherRestoredCents: 0,
      };
    }

    if (redemption.promoCodeId) {
      await tx.$executeRaw`
        UPDATE "promo_codes"
        SET "redemption_count" = GREATEST(0, "redemption_count" - 1),
            "updated_at" = ${input.now}
        WHERE "id" = ${redemption.promoCodeId}
      `;
    }
    return { reversed: true, status: "REVERSED", voucherRestoredCents: 0 };
  }

  if (redemption.kind === "VOUCHER") {
    const restoreCents = computeVoucherRestorationCents({
      discountCents: redemption.discountCents,
      refundPercent,
    });
    if (restoreCents <= 0) {
      return {
        reversed: false,
        status: redemption.status,
        voucherRestoredCents: 0,
      };
    }

    const targetStatus: DiscountRedemptionStatus =
      restoreCents >= redemption.discountCents ? "REVERSED" : "PARTIALLY_REVERSED";

    const claimed = await tx.bookingDiscountRedemption.updateMany({
      where: {
        id: redemption.id,
        status: { in: ["APPLIED", "QUALIFIED"] },
      },
      data: {
        status: targetStatus,
        reversedAt: input.now,
        reversalReason: input.reason,
        restoredCents: restoreCents,
        updatedAt: input.now,
      },
    });
    if (claimed.count === 0) {
      return {
        reversed: false,
        status: redemption.status,
        voucherRestoredCents: 0,
      };
    }

    if (redemption.giftVoucherId) {
      await tx.$executeRaw`
        UPDATE "gift_vouchers"
        SET "remaining_amount_cents" = LEAST("initial_amount_cents", "remaining_amount_cents" + ${restoreCents}),
            "status" = CASE
              WHEN "status" = 'CANCELLED'::"VoucherStatus" THEN 'CANCELLED'::"VoucherStatus"
              WHEN "expires_at" > ${input.now} THEN 'ACTIVE'::"VoucherStatus"
              ELSE 'EXPIRED'::"VoucherStatus"
            END,
            "updated_at" = ${input.now}
        WHERE "id" = ${redemption.giftVoucherId}
      `;
    }
    return {
      reversed: true,
      status: targetStatus,
      voucherRestoredCents: restoreCents,
    };
  }

  if (redemption.kind === "REFERRAL") {
    if (refundPercent < 100) {
      return {
        reversed: false,
        status: redemption.status,
        voucherRestoredCents: 0,
      };
    }

    const claimed = await tx.bookingDiscountRedemption.updateMany({
      where: {
        id: redemption.id,
        status: { in: ["APPLIED", "QUALIFIED"] },
      },
      data: {
        status: "REVERSED",
        reversedAt: input.now,
        reversalReason: input.reason,
        restoredCents: redemption.discountCents,
        updatedAt: input.now,
      },
    });
    if (claimed.count === 0) {
      return {
        reversed: false,
        status: redemption.status,
        voucherRestoredCents: 0,
      };
    }

    if (redemption.referralAttributionId) {
      await tx.referralAttribution.updateMany({
        where: {
          id: redemption.referralAttributionId,
          bookingId: input.bookingId,
          status: { in: ["PENDING", "QUALIFIED"] },
        },
        data: {
          bookingId: null,
          status: "PENDING",
          qualifiedAt: null,
        },
      });
    }
    return { reversed: true, status: "REVERSED", voucherRestoredCents: 0 };
  }

  return { reversed: false, status: redemption.status, voucherRestoredCents: 0 };
}

/**
 * Expires all PENDING_PAYMENT bookings linked to the given hold IDs, records
 * booking status history entries, and atomically reverses any applied promo,
 * voucher, or referral redemptions.
 */
export async function expirePendingBookingsForHoldIdsInTx(
  tx: Prisma.TransactionClient,
  input: {
    holdIds: readonly string[];
    reason: string;
    requireExpiredHold?: boolean;
    now: Date;
  },
): Promise<number> {
  if (input.holdIds.length === 0) {
    return 0;
  }

  const pendingBookings = await tx.booking.findMany({
    where: {
      holdId: { in: [...input.holdIds] },
      status: "PENDING_PAYMENT",
      ...(input.requireExpiredHold ? { hold: { status: "EXPIRED" } } : {}),
    },
    select: { id: true },
  });

  if (pendingBookings.length === 0) {
    return 0;
  }

  const bookingIds = pendingBookings.map((b) => b.id);
  const updated = await tx.booking.updateMany({
    where: {
      id: { in: bookingIds },
      status: "PENDING_PAYMENT",
    },
    data: {
      status: "EXPIRED",
      updatedAt: input.now,
    },
  });

  if (updated.count > 0) {
    await tx.bookingStatusHistory.createMany({
      data: bookingIds.map((bookingId) => ({
        bookingId,
        fromStatus: "PENDING_PAYMENT",
        toStatus: "EXPIRED",
        reason: input.reason,
        createdAt: input.now,
      })),
    });
  }

  for (const bookingId of bookingIds) {
    await reverseBookingDiscountInTx(tx, {
      bookingId,
      reason: input.reason,
      refundPercent: 100,
      now: input.now,
    });
  }

  return updated.count;
}
