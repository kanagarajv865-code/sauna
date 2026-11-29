import { assertIntegerCents, calculateBpsCents, roundHalfUp } from "@privesauna/shared";

export const DEFAULT_SEED_VAT_RATE_BPS = 2100;
export const DEFAULT_SEED_COMMISSION_RATE_BPS = 1500;

export type SeedCancellationPolicyType = "FLEXIBLE" | "MODERATE" | "STRICT";

export interface SeedCancellationPolicySnapshot {
  type: SeedCancellationPolicyType;
  freeCancelHoursBefore: number;
  partialCancelHoursBefore: number;
  partialRefundPercent: number;
}

export interface SeedBookingFinancials {
  subtotalCents: number;
  extrasCents: number;
  vatCents: number;
  totalCents: number;
  commissionRateBps: number;
  commissionCents: number;
  partnerNetCents: number;
  vatRateBps: number;
}

/**
 * Computes VAT-exclusive subtotal, Dutch BTW, platform commission, and partner net
 * matching `calculateSuiteQuote` and `computeBookingLedger`:
 *   subtotalCents + vatCents === totalCents
 *   partnerNetCents + commissionCents + vatCents === totalCents
 */
export function buildSeedBookingFinancials(input: {
  baseWithGuestsTotalCents: number;
  extrasCents: number;
  commissionRateBps?: number;
  vatRateBps?: number;
}): SeedBookingFinancials {
  const commissionRateBps = input.commissionRateBps ?? DEFAULT_SEED_COMMISSION_RATE_BPS;
  const vatRateBps = input.vatRateBps ?? DEFAULT_SEED_VAT_RATE_BPS;

  assertIntegerCents(input.baseWithGuestsTotalCents, "baseWithGuestsTotalCents");
  assertIntegerCents(input.extrasCents, "extrasCents");
  assertIntegerCents(commissionRateBps, "commissionRateBps");
  assertIntegerCents(vatRateBps, "vatRateBps");

  const totalCents = input.baseWithGuestsTotalCents + input.extrasCents;
  const subtotalCents = roundHalfUp((totalCents * 10_000) / (10_000 + vatRateBps));
  const vatCents = totalCents - subtotalCents;
  const commissionCents = calculateBpsCents(subtotalCents, commissionRateBps);
  const partnerNetCents = subtotalCents - commissionCents;

  return {
    subtotalCents,
    extrasCents: input.extrasCents,
    vatCents,
    totalCents,
    commissionRateBps,
    commissionCents,
    partnerNetCents,
    vatRateBps,
  };
}

/**
 * Matches `buildCancellationPolicySnapshot` in `@privesauna/booking-engine` so seeded
 * bookings evaluate free/partial refunds accurately when cancelled.
 */
export function buildSeedCancellationPolicySnapshot(
  type: SeedCancellationPolicyType,
): SeedCancellationPolicySnapshot {
  if (type === "FLEXIBLE") {
    return {
      type: "FLEXIBLE",
      freeCancelHoursBefore: 24,
      partialCancelHoursBefore: 6,
      partialRefundPercent: 50,
    };
  }
  if (type === "STRICT") {
    return {
      type: "STRICT",
      freeCancelHoursBefore: 168,
      partialCancelHoursBefore: 48,
      partialRefundPercent: 50,
    };
  }
  return {
    type: "MODERATE",
    freeCancelHoursBefore: 48,
    partialCancelHoursBefore: 24,
    partialRefundPercent: 50,
  };
}

export function isValidCancellationPolicySnapshot(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.type === "string" &&
    typeof record.freeCancelHoursBefore === "number" &&
    typeof record.partialCancelHoursBefore === "number" &&
    typeof record.partialRefundPercent === "number"
  );
}
