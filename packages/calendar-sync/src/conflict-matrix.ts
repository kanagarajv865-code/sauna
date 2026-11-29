import { DateTime } from "luxon";

export interface ExternalBusyCandidate {
  eventRowId: string;
  connectionId: string;
  externalEventId: string;
  title: string | null;
  guestStartUtc: Date;
  guestEndUtc: Date;
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
}

export interface FixedAllocationRange {
  allocationId: string;
  kind: "BOOKING" | "MANUAL_BLOCK";
  bookingId: string | null;
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
}

export interface PlannedExternalAllocation {
  eventRowId: string;
  guestStartUtc: Date;
  guestEndUtc: Date;
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
}

export interface ExternalBookingOverlap {
  eventRowId: string;
  connectionId: string;
  externalEventId: string;
  title: string | null;
  guestStartUtc: Date;
  guestEndUtc: Date;
  effectiveStartUtc: Date;
  effectiveEndUtc: Date;
  collidingBookingIds: string[];
}

export interface ExternalAllocationPlan {
  allocations: PlannedExternalAllocation[];
  bookingOverlaps: ExternalBookingOverlap[];
  conflictingEventRowIds: Set<string>;
}

type NumericInterval = readonly [number, number];

function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Subtracts a set of half-open `[start, end)` blocker intervals from `[rangeStart, rangeEnd)`,
 * returning sorted non-empty remaining segments.
 */
export function subtractHalfOpenIntervals(
  rangeStart: number,
  rangeEnd: number,
  blockers: readonly NumericInterval[],
): NumericInterval[] {
  if (rangeEnd <= rangeStart) return [];

  const relevant = blockers
    .filter(([bStart, bEnd]) => bEnd > rangeStart && bStart < rangeEnd)
    .map(([bStart, bEnd]): NumericInterval => [
      Math.max(rangeStart, bStart),
      Math.min(rangeEnd, bEnd),
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  if (relevant.length === 0) {
    return [[rangeStart, rangeEnd]];
  }

  // Merge overlapping blockers
  const merged: Array<[number, number]> = [];
  for (const [bStart, bEnd] of relevant) {
    const last = merged[merged.length - 1];
    if (last && bStart <= last[1]) {
      last[1] = Math.max(last[1], bEnd);
    } else {
      merged.push([bStart, bEnd]);
    }
  }

  const remaining: NumericInterval[] = [];
  let cursor = rangeStart;
  for (const [bStart, bEnd] of merged) {
    if (bStart > cursor) {
      remaining.push([cursor, bStart]);
    }
    cursor = Math.max(cursor, bEnd);
  }
  if (cursor < rangeEnd) {
    remaining.push([cursor, rangeEnd]);
  }
  return remaining;
}

/**
 * Deterministic conflict-matrix planner for `EXTERNAL_BUSY` allocations on a single suite.
 *
 * Guarantees:
 * 1. Overlapping external events (e.g., all-day + timed, back-to-back events whose
 *    cleaning buffers overlap, or multiple calendar connections on one suite) NEVER
 *    raise bogus confirmed-booking conflicts and NEVER drop uncovered intervals.
 * 2. Overlapping a `MANUAL_BLOCK` never raises a confirmed-booking conflict and still
 *    blocks any uncovered remainder of the external event.
 * 3. Overlapping one or more confirmed `BOOKING` allocations reports EVERY colliding
 *    `bookingId` so no confirmed booking conflict is silently lost, while still blocking
 *    the largest uncovered non-booking segment if one exists.
 * 4. Every planned allocation satisfies both PostgreSQL invariants:
 *    - `guest_end_utc > guest_start_utc`
 *    - `occupied_range @> tstzrange(guest_start_utc, guest_end_utc, '[)')`
 *    - pairwise disjoint `occupied_range` against all fixed and planned allocations.
 */
export function planExternalBusyAllocations(
  externalEvents: readonly ExternalBusyCandidate[],
  fixedAllocations: readonly FixedAllocationRange[],
): ExternalAllocationPlan {
  const occupied: Array<[number, number]> = fixedAllocations.map((a) => [
    a.effectiveStartUtc.getTime(),
    a.effectiveEndUtc.getTime(),
  ]);

  const bookingAllocations = fixedAllocations.filter(
    (a) => a.kind === "BOOKING" && Boolean(a.bookingId),
  );

  // Process earliest-starting first, breaking ties by longest effective span so
  // enclosing events (e.g. all-day blocks) are placed cleanly before shorter nested ones.
  const sortedEvents = [...externalEvents].sort((a, b) => {
    const startDiff = a.effectiveStartUtc.getTime() - b.effectiveStartUtc.getTime();
    if (startDiff !== 0) return startDiff;
    const durA = a.effectiveEndUtc.getTime() - a.effectiveStartUtc.getTime();
    const durB = b.effectiveEndUtc.getTime() - b.effectiveStartUtc.getTime();
    if (durB !== durA) return durB - durA;
    return a.eventRowId.localeCompare(b.eventRowId);
  });

  const allocations: PlannedExternalAllocation[] = [];
  const bookingOverlaps: ExternalBookingOverlap[] = [];
  const conflictingEventRowIds = new Set<string>();

  for (const ev of sortedEvents) {
    const effStart = ev.effectiveStartUtc.getTime();
    const effEnd = ev.effectiveEndUtc.getTime();
    if (effEnd <= effStart) continue;

    // 1. Detect ALL colliding confirmed bookings (ignoring MANUAL_BLOCK and EXTERNAL_BUSY)
    const collidingBookingIds = [
      ...new Set(
        bookingAllocations
          .filter((b) =>
            intervalsOverlap(
              effStart,
              effEnd,
              b.effectiveStartUtc.getTime(),
              b.effectiveEndUtc.getTime(),
            ),
          )
          .map((b) => b.bookingId!)
          .filter(Boolean),
      ),
    ];

    if (collidingBookingIds.length > 0) {
      conflictingEventRowIds.add(ev.eventRowId);
      bookingOverlaps.push({
        eventRowId: ev.eventRowId,
        connectionId: ev.connectionId,
        externalEventId: ev.externalEventId,
        title: ev.title,
        guestStartUtc: ev.guestStartUtc,
        guestEndUtc: ev.guestEndUtc,
        effectiveStartUtc: ev.effectiveStartUtc,
        effectiveEndUtc: ev.effectiveEndUtc,
        collidingBookingIds,
      });
    }

    // 2. Subtract all fixed allocations + already-placed EXTERNAL_BUSY segments
    const remainingSegments = subtractHalfOpenIntervals(effStart, effEnd, occupied);
    if (remainingSegments.length === 0) {
      continue;
    }

    // Because `resource_allocations.external_event_id` is UNIQUE (1 row per external event),
    // pick the largest uncovered segment when split across a fixed blocker in the middle.
    let bestSegment = remainingSegments[0]!;
    for (let i = 1; i < remainingSegments.length; i++) {
      const seg = remainingSegments[i]!;
      if (seg[1] - seg[0] > bestSegment[1] - bestSegment[0]) {
        bestSegment = seg;
      }
    }

    const [segStart, segEnd] = bestSegment;
    let clampedGuestStart = Math.max(ev.guestStartUtc.getTime(), segStart);
    let clampedGuestEnd = Math.min(ev.guestEndUtc.getTime(), segEnd);
    if (clampedGuestEnd <= clampedGuestStart) {
      clampedGuestStart = segStart;
      clampedGuestEnd = segEnd;
    }

    occupied.push([segStart, segEnd]);
    allocations.push({
      eventRowId: ev.eventRowId,
      guestStartUtc: new Date(clampedGuestStart),
      guestEndUtc: new Date(clampedGuestEnd),
      effectiveStartUtc: new Date(segStart),
      effectiveEndUtc: new Date(segEnd),
    });
  }

  return {
    allocations,
    bookingOverlaps,
    conflictingEventRowIds,
  };
}

/**
 * Adds every local calendar date touched by `[startUtc, endUtc)` (inclusive of intermediate
 * days for multi-day blocks, clamped to `[now - 1d, now + maxFutureDays]`) to `bag`.
 */
export function collectAffectedLocalDates(
  startUtc: Date,
  endUtc: Date,
  timezone: string,
  bag: Set<string>,
  now: Date = new Date(),
  maxFutureDays = 180,
): void {
  if (startUtc.getTime() <= 0 || endUtc.getTime() <= 0 || endUtc.getTime() <= startUtc.getTime()) {
    return;
  }

  const minMs = now.getTime() - 24 * 60 * 60_000;
  const maxMs = now.getTime() + maxFutureDays * 24 * 60 * 60_000;
  const clampedStartMs = Math.max(startUtc.getTime(), minMs);
  // Subtract 1ms from exclusive end so midnight-ending events (e.g. [Mon 00:00, Tue 00:00))
  // don't needlessly dirty Tue unless they actually extend past Tue 00:00.
  const clampedEndMs = Math.min(endUtc.getTime() - 1, maxMs);
  if (clampedEndMs < clampedStartMs) {
    return;
  }

  let cursor = DateTime.fromMillis(clampedStartMs, { zone: timezone }).startOf("day");
  const lastDay = DateTime.fromMillis(clampedEndMs, { zone: timezone }).startOf("day");

  let guard = 0;
  while (cursor.toMillis() <= lastDay.toMillis() && guard <= maxFutureDays + 2) {
    bag.add(cursor.toFormat("yyyy-MM-dd"));
    cursor = cursor.plus({ days: 1 });
    guard += 1;
  }
}
