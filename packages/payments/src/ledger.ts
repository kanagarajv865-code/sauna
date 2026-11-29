import { ApiError, assertIntegerCents, calculateBpsCents, roundHalfUp } from "@privesauna/shared";

export const DEFAULT_GLOBAL_COMMISSION_BPS = 1500;

export type CommissionScopeValue = "GLOBAL" | "PARTNER" | "LOCATION";

export interface CommissionRuleInput {
  scope: CommissionScopeValue;
  partnerOrgId: string | null;
  locationId: string | null;
  commissionBps: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

export interface ResolveCommissionInput {
  rules: readonly CommissionRuleInput[];
  partnerOrgId: string;
  locationId: string;
  partnerOverrideBps?: number | null;
  at: Date;
}

export function computeDepositCents(totalCents: number, depositBps: number): number {
  assertIntegerCents(totalCents, "totalCents");
  assertIntegerCents(depositBps, "depositBps");
  if (depositBps <= 0) {
    return 0;
  }
  return Math.min(totalCents, calculateBpsCents(totalCents, depositBps));
}

function latestActive(
  rules: readonly CommissionRuleInput[],
  at: Date,
  matches: (rule: CommissionRuleInput) => boolean,
): CommissionRuleInput | null {
  let best: CommissionRuleInput | null = null;
  for (const rule of rules) {
    if (!matches(rule)) continue;
    if (rule.effectiveFrom.getTime() > at.getTime()) continue;
    if (rule.effectiveTo && rule.effectiveTo.getTime() <= at.getTime()) continue;
    if (!best || rule.effectiveFrom.getTime() > best.effectiveFrom.getTime()) {
      best = rule;
    }
  }
  return best;
}

/**
 * Precedence: location rule, partner rule, partner override, global rule, platform default.
 */
export function resolveCommissionBps(input: ResolveCommissionInput): number {
  const location = latestActive(
    input.rules,
    input.at,
    (rule) => rule.scope === "LOCATION" && rule.locationId === input.locationId,
  );
  if (location) return location.commissionBps;

  const partner = latestActive(
    input.rules,
    input.at,
    (rule) => rule.scope === "PARTNER" && rule.partnerOrgId === input.partnerOrgId,
  );
  if (partner) return partner.commissionBps;

  if (input.partnerOverrideBps !== null && input.partnerOverrideBps !== undefined) {
    return input.partnerOverrideBps;
  }

  const global = latestActive(input.rules, input.at, (rule) => rule.scope === "GLOBAL");
  if (global) return global.commissionBps;

  return DEFAULT_GLOBAL_COMMISSION_BPS;
}

export interface BookingLedgerSnapshot {
  commissionRateBps: number;
  commissionCents: number;
  partnerNetCents: number;
}

/**
 * Commission is calculated on the VAT-exclusive subtotal. Partner net is what remains
 * after commission, and total = partnerNet + commission + vat holds exactly.
 */
export function computeBookingLedger(input: {
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  commissionRateBps: number;
}): BookingLedgerSnapshot {
  assertIntegerCents(input.subtotalCents, "subtotalCents");
  assertIntegerCents(input.vatCents, "vatCents");
  assertIntegerCents(input.totalCents, "totalCents");
  if (input.subtotalCents + input.vatCents !== input.totalCents) {
    throw new ApiError(500, "INTERNAL_ERROR", "Bedragen van de boeking zijn niet in balans.", {
      subtotalCents: input.subtotalCents,
      vatCents: input.vatCents,
      totalCents: input.totalCents,
    });
  }
  const commissionCents = calculateBpsCents(input.subtotalCents, input.commissionRateBps);
  const partnerNetCents = input.subtotalCents - commissionCents;
  return {
    commissionRateBps: input.commissionRateBps,
    commissionCents,
    partnerNetCents,
  };
}

export interface RefundSplit {
  refundVatCents: number;
  refundSubtotalCents: number;
  refundCommissionCents: number;
  partnerShareCents: number;
}

/**
 * Splits a refund proportionally across VAT, platform commission and partner share so that
 * every refund reverses exactly the part of the original booking it refers to.
 */
export function computeRefundSplit(input: {
  refundCents: number;
  totalCents: number;
  vatCents: number;
  commissionRateBps: number;
}): RefundSplit {
  assertIntegerCents(input.refundCents, "refundCents");
  assertIntegerCents(input.totalCents, "totalCents");
  assertIntegerCents(input.vatCents, "vatCents");
  if (input.totalCents <= 0 || input.refundCents < 0 || input.refundCents > input.totalCents) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldig terugbetalingsbedrag.");
  }
  const refundVatCents = roundHalfUp((input.refundCents * input.vatCents) / input.totalCents);
  const refundSubtotalCents = input.refundCents - refundVatCents;
  const refundCommissionCents = calculateBpsCents(refundSubtotalCents, input.commissionRateBps);
  return {
    refundVatCents,
    refundSubtotalCents,
    refundCommissionCents,
    partnerShareCents: refundSubtotalCents - refundCommissionCents,
  };
}
