import type { CancellationPolicyType } from "@privesauna/db";
import { ApiError, assertIntegerCents, roundHalfUp } from "@privesauna/shared";
import type {
  CancellationPolicySnapshot,
  CancellationRefundDecision,
  PricingSnapshot,
} from "./types";

const DEFAULT_NL_VAT_RATE_BPS = 2100; // 21.00% NL standard VAT

export interface SuitePricingSource {
  minGuests: number;
  maxGuests: number;
  includedGuests: number;
  basePriceCents: number;
  extraGuestPriceCents: number;
  minDurationMins: number;
  maxDurationMins: number;
}

export interface DurationOptionPricingSource {
  durationMins: number;
  priceCents: number;
  includedGuests: number;
  extraGuestPriceCents: number;
  isActive: boolean;
}

export function calculateSuiteQuote(input: {
  suite: SuitePricingSource;
  durationOptions: readonly DurationOptionPricingSource[];
  durationMins: number;
  guestCount: number;
  extrasCents?: number;
  discountCents?: number;
  vatRateBps?: number;
}): PricingSnapshot {
  const { suite, durationOptions, durationMins, guestCount } = input;
  const extrasCents = input.extrasCents ?? 0;
  const discountCents = input.discountCents ?? 0;
  const vatRateBps = input.vatRateBps ?? DEFAULT_NL_VAT_RATE_BPS;

  assertIntegerCents(extrasCents, "extrasCents");
  assertIntegerCents(discountCents, "discountCents");
  assertIntegerCents(vatRateBps, "vatRateBps");

  if (extrasCents < 0 || discountCents < 0 || vatRateBps < 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Prijs- en kortingsbedragen mogen niet negatief zijn.",
    );
  }

  if (!Number.isInteger(guestCount) || guestCount < suite.minGuests || guestCount > suite.maxGuests) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Aantal gasten moet tussen ${suite.minGuests} en ${suite.maxGuests} liggen.`,
      { minGuests: suite.minGuests, maxGuests: suite.maxGuests, guestCount },
    );
  }

  if (
    !Number.isInteger(durationMins) ||
    durationMins < suite.minDurationMins ||
    durationMins > suite.maxDurationMins
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Duur moet tussen ${suite.minDurationMins} en ${suite.maxDurationMins} minuten liggen.`,
      {
        minDurationMins: suite.minDurationMins,
        maxDurationMins: suite.maxDurationMins,
        durationMins,
      },
    );
  }

  const matchingOption = durationOptions.find(
    (opt) => opt.isActive && opt.durationMins === durationMins,
  );

  const baseDurationPriceCents = matchingOption
    ? matchingOption.priceCents
    : roundHalfUp((suite.basePriceCents * durationMins) / suite.minDurationMins);

  const includedGuests = matchingOption
    ? matchingOption.includedGuests
    : suite.includedGuests;

  const extraGuestPriceCents = matchingOption
    ? matchingOption.extraGuestPriceCents
    : suite.extraGuestPriceCents;

  const extraGuestCount = Math.max(0, guestCount - includedGuests);
  const extraGuestsCents = extraGuestCount * extraGuestPriceCents;

  const grossCents = baseDurationPriceCents + extraGuestsCents + extrasCents;
  const effectiveDiscountCents = Math.min(grossCents, discountCents);
  const totalCents = Math.max(0, grossCents - effectiveDiscountCents);

  // Prices shown to Dutch consumers are VAT-inclusive (all-in pricing).
  const subtotalCents = roundHalfUp((totalCents * 10_000) / (10_000 + vatRateBps));
  const vatCents = totalCents - subtotalCents;

  return {
    currency: "EUR",
    durationMins,
    guestCount,
    includedGuests,
    extraGuestCount,
    baseDurationPriceCents,
    extraGuestsCents,
    extrasCents,
    discountCents: effectiveDiscountCents,
    subtotalCents,
    vatRateBps,
    vatCents,
    totalCents,
  };
}

export function applyDiscountToPricingSnapshot(
  pricing: PricingSnapshot,
  discountCents: number,
): PricingSnapshot {
  assertIntegerCents(discountCents, "discountCents");
  if (discountCents < 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Kortingsbedrag mag niet negatief zijn.",
    );
  }

  const grossCents =
    pricing.baseDurationPriceCents + pricing.extraGuestsCents + pricing.extrasCents;
  const effectiveDiscountCents = Math.min(grossCents, discountCents);
  const totalCents = Math.max(0, grossCents - effectiveDiscountCents);
  const subtotalCents = roundHalfUp(
    (totalCents * 10_000) / (10_000 + pricing.vatRateBps),
  );
  const vatCents = totalCents - subtotalCents;

  return {
    ...pricing,
    discountCents: effectiveDiscountCents,
    subtotalCents,
    vatCents,
    totalCents,
  };
}

export function buildCancellationPolicySnapshot(
  type: CancellationPolicyType,
  customJson?: unknown,
): CancellationPolicySnapshot {
  if (type === "FLEXIBLE") {
    return {
      type,
      freeCancelHoursBefore: 24,
      partialCancelHoursBefore: 6,
      partialRefundPercent: 50,
    };
  }
  if (type === "STRICT") {
    return {
      type,
      freeCancelHoursBefore: 168, // 7 days
      partialCancelHoursBefore: 48,
      partialRefundPercent: 50,
    };
  }
  if (type === "CUSTOM" && customJson && typeof customJson === "object") {
    const raw = customJson as Record<string, unknown>;
    const free =
      typeof raw.freeCancelHoursBefore === "number" ? raw.freeCancelHoursBefore : 48;
    const partial =
      typeof raw.partialCancelHoursBefore === "number" ? raw.partialCancelHoursBefore : 24;
    const percent =
      typeof raw.partialRefundPercent === "number" ? raw.partialRefundPercent : 50;
    return {
      type,
      freeCancelHoursBefore: Math.max(0, free),
      partialCancelHoursBefore: Math.max(0, partial),
      partialRefundPercent: Math.min(100, Math.max(0, percent)),
    };
  }

  // Default: MODERATE
  return {
    type: "MODERATE",
    freeCancelHoursBefore: 48,
    partialCancelHoursBefore: 24,
    partialRefundPercent: 50,
  };
}

export function evaluateCancellationRefund(input: {
  policy: CancellationPolicySnapshot;
  totalCents: number;
  guestStartUtc: Date;
  cancelledBy: "CUSTOMER" | "PARTNER" | "ADMIN";
  now?: Date;
}): CancellationRefundDecision {
  assertIntegerCents(input.totalCents, "totalCents");
  const now = input.now ?? new Date();
  const hoursBeforeStart =
    (input.guestStartUtc.getTime() - now.getTime()) / (60 * 60 * 1000);

  // Partner or Admin cancellations always refund 100% to protect customer trust.
  if (input.cancelledBy === "PARTNER" || input.cancelledBy === "ADMIN") {
    return {
      tier: "FULL",
      refundPercent: 100,
      refundableCents: input.totalCents,
      hoursBeforeStart,
    };
  }

  // Fall back to canonical policy thresholds if a stored snapshot lacks numeric fields.
  const hasThresholds =
    typeof input.policy.freeCancelHoursBefore === "number" &&
    Number.isFinite(input.policy.freeCancelHoursBefore) &&
    typeof input.policy.partialCancelHoursBefore === "number" &&
    Number.isFinite(input.policy.partialCancelHoursBefore) &&
    typeof input.policy.partialRefundPercent === "number" &&
    Number.isFinite(input.policy.partialRefundPercent);
  const policy = hasThresholds
    ? input.policy
    : buildCancellationPolicySnapshot(input.policy.type ?? "MODERATE");

  if (hoursBeforeStart >= policy.freeCancelHoursBefore) {
    return {
      tier: "FULL",
      refundPercent: 100,
      refundableCents: input.totalCents,
      hoursBeforeStart,
    };
  }

  if (hoursBeforeStart >= policy.partialCancelHoursBefore) {
    const refundableCents = roundHalfUp(
      (input.totalCents * policy.partialRefundPercent) / 100,
    );
    return {
      tier: "PARTIAL",
      refundPercent: policy.partialRefundPercent,
      refundableCents,
      hoursBeforeStart,
    };
  }

  return {
    tier: "NONE",
    refundPercent: 0,
    refundableCents: 0,
    hoursBeforeStart,
  };
}
