import { prisma, type CalendarHealthStatus, type PrismaClient } from "@privesauna/db";
import {
  addMinutes,
  ApiError,
  computeOccupiedInterval,
  formatAmsterdamTime,
  getIsoDayOfWeek,
  localDateStringToDbDate,
  rangesOverlap,
  resolveLocalWindowUtc,
  utcToLocalDateString,
} from "@privesauna/shared";
import { queryBlockingAllocationsForWindow, type TxClient } from "./allocations";
import type {
  AvailabilitySlot,
  SuiteAvailabilityResult,
} from "./types";

export interface CalendarConnectionHealthSource {
  id: string;
  healthStatus: CalendarHealthStatus;
  lastSyncedAt: Date | null;
}

export interface CalendarHealthEvaluation {
  healthy: boolean;
  reason?: string;
}

/**
 * Fail-closed calendar freshness gate.
 * If a suite has external calendar connections, no connection may be STALE or DISCONNECTED,
 * and every connection (including DEGRADED connections undergoing transient retry backoff)
 * must have synced within `stalenessThresholdMins` (default 30 min) before live slots
 * can be exposed or held.
 */
export function evaluateCalendarHealth(
  connections: readonly CalendarConnectionHealthSource[],
  stalenessThresholdMins: number,
  now: Date = new Date(),
): CalendarHealthEvaluation {
  if (connections.length === 0) {
    return { healthy: true };
  }

  const thresholdMs = stalenessThresholdMins * 60_000;

  for (const conn of connections) {
    if (conn.healthStatus === "STALE" || conn.healthStatus === "DISCONNECTED") {
      return {
        healthy: false,
        reason: `Calendar connection ${conn.id} status is ${conn.healthStatus}`,
      };
    }
    if (!conn.lastSyncedAt) {
      return {
        healthy: false,
        reason: `Calendar connection ${conn.id} has never synced`,
      };
    }
    if (now.getTime() - conn.lastSyncedAt.getTime() > thresholdMs) {
      return {
        healthy: false,
        reason: `Calendar connection ${conn.id} last synced more than ${stalenessThresholdMins} minutes ago`,
      };
    }
  }

  return { healthy: true };
}

export interface EffectiveScheduleWindow {
  isClosed: boolean;
  openLocalTime?: string;
  closeLocalTime?: string;
}

export interface WeeklyScheduleSource {
  dayOfWeek: number;
  isClosed: boolean;
  openLocalTime: string;
  closeLocalTime: string;
}

export interface AvailabilityOverrideSource {
  isClosed: boolean;
  openLocalTime: string | null;
  closeLocalTime: string | null;
}

export function resolveEffectiveScheduleForDate(input: {
  localDate: string;
  timezone: string;
  weeklySchedules: readonly WeeklyScheduleSource[];
  override?: AvailabilityOverrideSource | null;
}): EffectiveScheduleWindow {
  if (input.override) {
    if (input.override.isClosed) {
      return { isClosed: true };
    }
    if (input.override.openLocalTime && input.override.closeLocalTime) {
      return {
        isClosed: false,
        openLocalTime: input.override.openLocalTime,
        closeLocalTime: input.override.closeLocalTime,
      };
    }
  }

  const dow = getIsoDayOfWeek(input.localDate, input.timezone);
  const weekly = input.weeklySchedules.find((s) => s.dayOfWeek === dow);
  if (!weekly || weekly.isClosed) {
    return { isClosed: true };
  }

  return {
    isClosed: false,
    openLocalTime: weekly.openLocalTime,
    closeLocalTime: weekly.closeLocalTime,
  };
}

export interface BlockingInterval {
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
}

export interface ComputeAvailableSlotsInput {
  localDate: string;
  timezone: string;
  durationMins: number;
  openLocalTime: string;
  closeLocalTime: string;
  slotGranularityMins: number;
  prepBufferMins: number;
  cleaningBufferMins: number;
  allowCleaningAfterClose: boolean;
  minLeadTimeMins: number;
  maxAdvanceDays: number;
  blockingIntervals: readonly BlockingInterval[];
  now?: Date;
}

/**
 * Pure, deterministic DST-safe slot calculator.
 * Steps candidate start times monotonically in UTC so spring-forward gaps
 * are never emitted and fall-back repeated hours are emitted unambiguously once per UTC instant.
 */
export function computeAvailableSlots(
  input: ComputeAvailableSlotsInput,
): AvailabilitySlot[] {
  const now = input.now ?? new Date();
  const { openUtc, closeUtc } = resolveLocalWindowUtc(
    input.localDate,
    input.openLocalTime,
    input.closeLocalTime,
    input.timezone,
  );

  const earliestStartUtc = addMinutes(now, input.minLeadTimeMins);
  const latestAllowedStartUtc = new Date(
    now.getTime() + input.maxAdvanceDays * 24 * 60 * 60 * 1000,
  );

  const slots: AvailabilitySlot[] = [];
  let cursorUtc = new Date(openUtc.getTime());

  // Guard against infinite loops if granularity is invalid
  const stepMins = Math.max(5, input.slotGranularityMins);

  while (true) {
    const guestStartUtc = new Date(cursorUtc.getTime());
    const guestEndUtc = addMinutes(guestStartUtc, input.durationMins);

    const { effectiveStartUtc, effectiveEndUtc } = computeOccupiedInterval({
      guestStartUtc,
      guestEndUtc,
      prepBufferMins: input.prepBufferMins,
      cleaningBufferMins: input.cleaningBufferMins,
    });

    const boundaryEndUtc = input.allowCleaningAfterClose
      ? guestEndUtc
      : effectiveEndUtc;

    if (boundaryEndUtc.getTime() > closeUtc.getTime()) {
      break;
    }

    const meetsLeadTime = guestStartUtc.getTime() >= earliestStartUtc.getTime();
    const withinMaxAdvance = guestStartUtc.getTime() <= latestAllowedStartUtc.getTime();

    if (meetsLeadTime && withinMaxAdvance) {
      const collides = input.blockingIntervals.some((interval) =>
        rangesOverlap(
          effectiveStartUtc,
          effectiveEndUtc,
          interval.effectiveStartUtc,
          interval.effectiveEndUtc,
        ),
      );

      if (!collides) {
        slots.push({
          startUtc: guestStartUtc.toISOString(),
          endUtc: guestEndUtc.toISOString(),
          effectiveStartUtc: effectiveStartUtc.toISOString(),
          effectiveEndUtc: effectiveEndUtc.toISOString(),
          startLocalTime: formatAmsterdamTime(guestStartUtc, input.timezone),
          endLocalTime: formatAmsterdamTime(guestEndUtc, input.timezone),
          durationMins: input.durationMins,
        });
      }
    }

    cursorUtc = addMinutes(cursorUtc, stepMins);
  }

  return slots;
}

function previousLocalDateString(localDate: string): string {
  const dt = localDateStringToDbDate(localDate);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Validates that a candidate booking/hold window satisfies suite status, location status,
 * calendar sync health, duration limits, lead time, advance limit, and opening hours.
 */
export async function validateSuiteSlotPolicy(
  txOrClient: PrismaClient | TxClient,
  input: {
    suiteId: string;
    guestStartUtc: Date;
    guestEndUtc: Date;
    now: Date;
    skipLeadTimeCheck?: boolean;
  },
) {
  const suite = await txOrClient.suite.findUnique({
    where: { id: input.suiteId },
    include: {
      location: true,
      durationOptions: { where: { isActive: true } },
      weeklySchedules: true,
      calendarConnections: true,
    },
  });

  if (!suite) {
    throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
  }

  if (suite.status !== "ACTIVE" || suite.location.status !== "ACTIVE") {
    throw new ApiError(
      409,
      "SUITE_INACTIVE",
      "Deze privésauna suite is momenteel niet boekbaar.",
    );
  }

  const calHealth = evaluateCalendarHealth(
    suite.calendarConnections,
    suite.externalCalendarStalenessMins,
    input.now,
  );
  if (!calHealth.healthy) {
    throw new ApiError(
      503,
      "CALENDAR_UNAVAILABLE",
      "Beschikbaarheid van deze suite wordt tijdelijk gesynchroniseerd. Probeer het later opnieuw.",
      { reason: calHealth.reason },
    );
  }

  const durationMs = input.guestEndUtc.getTime() - input.guestStartUtc.getTime();
  if (durationMs <= 0 || durationMs % 60_000 !== 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Eindtijd moet na begintijd liggen in hele minuten.",
    );
  }
  const durationMins = durationMs / 60_000;

  if (durationMins < suite.minDurationMins || durationMins > suite.maxDurationMins) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Duur moet tussen ${suite.minDurationMins} en ${suite.maxDurationMins} minuten liggen.`,
    );
  }

  if (!input.skipLeadTimeCheck) {
    const earliest = addMinutes(input.now, suite.minLeadTimeMins);
    if (input.guestStartUtc.getTime() < earliest.getTime()) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `Boekingen moeten minimaal ${suite.minLeadTimeMins} minuten vooraf worden gemaakt.`,
      );
    }

    const latest = new Date(
      input.now.getTime() + suite.maxAdvanceDays * 24 * 60 * 60 * 1000,
    );
    if (input.guestStartUtc.getTime() > latest.getTime()) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `Boekingen kunnen maximaal ${suite.maxAdvanceDays} dagen vooruit worden gemaakt.`,
      );
    }
  }

  const timezone = suite.location.timezone;
  const localDate = utcToLocalDateString(input.guestStartUtc, timezone);
  const prevLocalDate = previousLocalDateString(localDate);

  const overrides = await txOrClient.suiteAvailabilityOverride.findMany({
    where: {
      suiteId: suite.id,
      localDate: {
        in: [localDateStringToDbDate(localDate), localDateStringToDbDate(prevLocalDate)],
      },
    },
  });

  const overrideByDate = new Map(
    overrides.map((o) => [o.localDate.toISOString().slice(0, 10), o]),
  );

  const { effectiveStartUtc, effectiveEndUtc } = computeOccupiedInterval({
    guestStartUtc: input.guestStartUtc,
    guestEndUtc: input.guestEndUtc,
    prepBufferMins: suite.prepBufferMins,
    cleaningBufferMins: suite.cleaningBufferMins,
  });

  const boundaryEndUtc = suite.allowCleaningAfterClose
    ? input.guestEndUtc
    : effectiveEndUtc;

  const fitsWindow = (candidateDate: string): boolean => {
    const sched = resolveEffectiveScheduleForDate({
      localDate: candidateDate,
      timezone,
      weeklySchedules: suite.weeklySchedules,
      override: overrideByDate.get(candidateDate) ?? null,
    });
    if (sched.isClosed || !sched.openLocalTime || !sched.closeLocalTime) {
      return false;
    }
    const { openUtc, closeUtc } = resolveLocalWindowUtc(
      candidateDate,
      sched.openLocalTime,
      sched.closeLocalTime,
      timezone,
    );
    return (
      input.guestStartUtc.getTime() >= openUtc.getTime() &&
      boundaryEndUtc.getTime() <= closeUtc.getTime()
    );
  };

  if (!fitsWindow(localDate) && !fitsWindow(prevLocalDate)) {
    throw new ApiError(
      400,
      "SLOT_UNAVAILABLE",
      "Het gekozen tijdslot valt buiten de openingstijden van deze suite.",
    );
  }

  return {
    suite,
    durationMins,
    timezone,
    localDate,
    effectiveStartUtc,
    effectiveEndUtc,
  };
}

export async function getSuiteAvailability(input: {
  suiteId: string;
  localDate: string;
  durationMins?: number;
  now?: Date;
  client?: PrismaClient | TxClient;
}): Promise<SuiteAvailabilityResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const suite = await client.suite.findUnique({
    where: { id: input.suiteId },
    include: {
      location: true,
      durationOptions: { where: { isActive: true }, orderBy: { durationMins: "asc" } },
      weeklySchedules: true,
      calendarConnections: true,
    },
  });

  if (!suite) {
    throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
  }

  const durationMins = input.durationMins ?? suite.minDurationMins;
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
  const timezone = suite.location.timezone;

  if (suite.location.status !== "ACTIVE") {
    return {
      suiteId: suite.id,
      locationId: suite.locationId,
      localDate: input.localDate,
      timezone,
      durationMins,
      bookable: false,
      unavailableReason: "LOCATION_INACTIVE",
      slots: [],
    };
  }

  if (suite.status !== "ACTIVE") {
    return {
      suiteId: suite.id,
      locationId: suite.locationId,
      localDate: input.localDate,
      timezone,
      durationMins,
      bookable: false,
      unavailableReason: "SUITE_INACTIVE",
      slots: [],
    };
  }

  const calHealth = evaluateCalendarHealth(
    suite.calendarConnections,
    suite.externalCalendarStalenessMins,
    now,
  );
  if (!calHealth.healthy) {
    return {
      suiteId: suite.id,
      locationId: suite.locationId,
      localDate: input.localDate,
      timezone,
      durationMins,
      bookable: false,
      unavailableReason: "CALENDAR_SYNC_UNHEALTHY",
      slots: [],
    };
  }

  const override = await client.suiteAvailabilityOverride.findUnique({
    where: {
      suiteId_localDate: {
        suiteId: suite.id,
        localDate: localDateStringToDbDate(input.localDate),
      },
    },
  });

  const schedule = resolveEffectiveScheduleForDate({
    localDate: input.localDate,
    timezone,
    weeklySchedules: suite.weeklySchedules,
    override,
  });

  if (schedule.isClosed || !schedule.openLocalTime || !schedule.closeLocalTime) {
    return {
      suiteId: suite.id,
      locationId: suite.locationId,
      localDate: input.localDate,
      timezone,
      durationMins,
      bookable: false,
      unavailableReason: "CLOSED_ON_DATE",
      slots: [],
    };
  }

  const { openUtc, closeUtc } = resolveLocalWindowUtc(
    input.localDate,
    schedule.openLocalTime,
    schedule.closeLocalTime,
    timezone,
  );

  // Pad query window by prep & cleaning buffers so edge allocations are always fetched.
  const windowStartUtc = addMinutes(openUtc, -suite.prepBufferMins);
  const windowEndUtc = addMinutes(closeUtc, suite.cleaningBufferMins);

  const blocking = await queryBlockingAllocationsForWindow(client, {
    suiteId: suite.id,
    windowStartUtc,
    windowEndUtc,
    now,
  });

  const slots = computeAvailableSlots({
    localDate: input.localDate,
    timezone,
    durationMins,
    openLocalTime: schedule.openLocalTime,
    closeLocalTime: schedule.closeLocalTime,
    slotGranularityMins: suite.slotGranularityMins,
    prepBufferMins: suite.prepBufferMins,
    cleaningBufferMins: suite.cleaningBufferMins,
    allowCleaningAfterClose: suite.allowCleaningAfterClose,
    minLeadTimeMins: suite.minLeadTimeMins,
    maxAdvanceDays: suite.maxAdvanceDays,
    blockingIntervals: blocking,
    now,
  });

  const matchingOpt = suite.durationOptions.find((o) => o.durationMins === durationMins);
  const minPriceCents = matchingOpt ? matchingOpt.priceCents : suite.basePriceCents;

  return {
    suiteId: suite.id,
    locationId: suite.locationId,
    localDate: input.localDate,
    timezone,
    durationMins,
    bookable: slots.length > 0,
    slots,
    minPriceCents,
  };
}

/**
 * Recomputes and upserts the `suite_daily_availability` read model for the given suite and dates.
 * Used after holds, bookings, cancellations, reschedules, manual blocks, and hold reaping.
 */
export async function recomputeSuiteDailyAvailability(input: {
  suiteId: string;
  localDates: readonly string[];
  now?: Date;
  client?: PrismaClient | TxClient;
}): Promise<number> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const uniqueDates = [...new Set(input.localDates)];

  let updated = 0;
  for (const localDate of uniqueDates) {
    const result = await getSuiteAvailability({
      suiteId: input.suiteId,
      localDate,
      now,
      client,
    });

    const dateObj = localDateStringToDbDate(localDate);
    const earliestSlot = result.slots[0];

    await client.suiteDailyAvailability.upsert({
      where: {
        suiteId_localDate: {
          suiteId: input.suiteId,
          localDate: dateObj,
        },
      },
      create: {
        suiteId: input.suiteId,
        localDate: dateObj,
        isBookable: result.slots.length > 0,
        availableSlotCount: result.slots.length,
        earliestStartUtc: earliestSlot ? new Date(earliestSlot.startUtc) : null,
        minPriceCents: result.slots.length > 0 ? (result.minPriceCents ?? null) : null,
        recomputedAt: now,
      },
      update: {
        isBookable: result.slots.length > 0,
        availableSlotCount: result.slots.length,
        earliestStartUtc: earliestSlot ? new Date(earliestSlot.startUtc) : null,
        minPriceCents: result.slots.length > 0 ? (result.minPriceCents ?? null) : null,
        recomputedAt: now,
      },
    });
    updated += 1;
  }

  return updated;
}
