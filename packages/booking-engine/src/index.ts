import { ApiError, DEFAULT_BOOKING_POLICY, type AppEnv } from "@privesauna/shared";

/**
 * Phase 2 Foundation Skeleton for @privesauna/booking-engine.
 * Full suite scheduling, GiST exclusion allocations, holds, and rescheduling
 * are implemented in Phase 3.
 */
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

export interface AvailabilitySlot {
  startUtc: string;
  endUtc: string;
  durationMins: number;
}

export interface AvailabilityPort {
  getSuiteSlots(input: {
    suiteId: string;
    localDate: string;
    durationMins: number;
  }): Promise<readonly AvailabilitySlot[]>;
}

export class StubAvailabilityService implements AvailabilityPort {
  async getSuiteSlots(): Promise<readonly AvailabilitySlot[]> {
    throw new ApiError(
      501,
      "NOT_IMPLEMENTED",
      "Booking availability engine is scheduled for Phase 3.",
    );
  }
}
