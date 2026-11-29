import type { BookingStatus, CancellationPolicyType } from "@privesauna/db";
import { ApiError, DEFAULT_BOOKING_POLICY, type AppEnv } from "@privesauna/shared";

export interface BookingPolicyConfig {
  holdTtlMins: number;
  holdMaxTtlMins: number;
  defaultCleaningBufferMins: number;
  defaultSlotGranularityMins: number;
  calendarStalenessThresholdMins: number;
}

export function resolveBookingPolicy(
  env?: Pick<
    AppEnv,
    | "BOOKING_HOLD_TTL_MINS"
    | "BOOKING_HOLD_MAX_TTL_MINS"
    | "BOOKING_DEFAULT_CLEANING_BUFFER_MINS"
    | "BOOKING_DEFAULT_SLOT_GRANULARITY_MINS"
    | "CALENDAR_STALENESS_THRESHOLD_MINS"
  >,
): BookingPolicyConfig {
  if (!env) {
    return { ...DEFAULT_BOOKING_POLICY };
  }
  return {
    holdTtlMins: env.BOOKING_HOLD_TTL_MINS,
    holdMaxTtlMins: env.BOOKING_HOLD_MAX_TTL_MINS,
    defaultCleaningBufferMins: env.BOOKING_DEFAULT_CLEANING_BUFFER_MINS,
    defaultSlotGranularityMins: env.BOOKING_DEFAULT_SLOT_GRANULARITY_MINS,
    calendarStalenessThresholdMins: env.CALENDAR_STALENESS_THRESHOLD_MINS,
  };
}

export interface PricingSnapshot {
  currency: "EUR";
  durationMins: number;
  guestCount: number;
  includedGuests: number;
  extraGuestCount: number;
  baseDurationPriceCents: number;
  extraGuestsCents: number;
  extrasCents: number;
  discountCents: number;
  subtotalCents: number;
  vatRateBps: number;
  vatCents: number;
  totalCents: number;
}

export interface AvailabilitySlot {
  startUtc: string;
  endUtc: string;
  effectiveStartUtc: string;
  effectiveEndUtc: string;
  startLocalTime: string;
  endLocalTime: string;
  durationMins: number;
}

export type AvailabilityUnavailabilityReason =
  | "SUITE_INACTIVE"
  | "LOCATION_INACTIVE"
  | "CALENDAR_SYNC_UNHEALTHY"
  | "CLOSED_ON_DATE";

export interface SuiteAvailabilityResult {
  suiteId: string;
  locationId: string;
  localDate: string;
  timezone: string;
  durationMins: number;
  bookable: boolean;
  unavailableReason?: AvailabilityUnavailabilityReason;
  slots: readonly AvailabilitySlot[];
  minPriceCents?: number;
}

export interface CancellationPolicySnapshot {
  type: CancellationPolicyType;
  freeCancelHoursBefore: number;
  partialCancelHoursBefore: number;
  partialRefundPercent: number;
}

export interface CancellationRefundDecision {
  tier: "FULL" | "PARTIAL" | "NONE";
  refundPercent: number;
  refundableCents: number;
  hoursBeforeStart: number;
}

export const ALLOWED_BOOKING_TRANSITIONS: Record<
  BookingStatus,
  readonly BookingStatus[]
> = {
  PENDING_PAYMENT: [
    "CONFIRMED",
    "EXPIRED",
    "CANCELLED_BY_CUSTOMER",
    "CANCELLED_BY_PARTNER",
    "CANCELLED_BY_ADMIN",
  ],
  CONFIRMED: [
    "COMPLETED",
    "NO_SHOW",
    "CANCELLED_BY_CUSTOMER",
    "CANCELLED_BY_PARTNER",
    "CANCELLED_BY_ADMIN",
  ],
  CANCELLED_BY_CUSTOMER: ["REFUNDED"],
  CANCELLED_BY_PARTNER: ["REFUNDED"],
  CANCELLED_BY_ADMIN: ["REFUNDED"],
  COMPLETED: [],
  NO_SHOW: [],
  // Late Mollie webhook can recover EXPIRED -> CONFIRMED only if slot re-acquires cleanly.
  EXPIRED: ["CONFIRMED", "REFUNDED"],
  REFUNDED: [],
};

export function canTransitionBookingStatus(
  from: BookingStatus,
  to: BookingStatus,
): boolean {
  return ALLOWED_BOOKING_TRANSITIONS[from].includes(to);
}

export function assertBookingTransition(
  from: BookingStatus,
  to: BookingStatus,
): void {
  if (!canTransitionBookingStatus(from, to)) {
    throw new ApiError(
      409,
      "INVALID_STATE_TRANSITION",
      `Ongeldige boekingsstatusovergang van ${from} naar ${to}.`,
      { from, to },
    );
  }
}

/**
 * Detects PostgreSQL SQLSTATE 23P01 (exclusion_violation) surfaced through Prisma raw queries.
 */
export function isPgExclusionViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const errObj = error as {
    code?: unknown;
    message?: unknown;
    meta?: { code?: unknown; message?: unknown };
  };
  if (errObj.code === "23P01" || errObj.meta?.code === "23P01") {
    return true;
  }
  const msg = String(errObj.message ?? "") + " " + String(errObj.meta?.message ?? "");
  return (
    msg.includes("23P01") ||
    msg.includes("no_overlapping_active_suite_allocations") ||
    msg.includes("exclusion constraint")
  );
}

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const errObj = error as { code?: unknown; meta?: { code?: unknown } };
  return errObj.code === "P2002" || errObj.code === "23505" || errObj.meta?.code === "23505";
}
