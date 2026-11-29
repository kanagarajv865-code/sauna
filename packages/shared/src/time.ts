import { DateTime } from "luxon";

export const EUROPE_AMSTERDAM_TZ = "Europe/Amsterdam" as const;

const LOCAL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_TIME_REGEX = /^(\d{2}):(\d{2})$/;

export function toUtcIsoString(date: Date): string {
  return date.toISOString();
}

export function formatAmsterdamDateTime(
  date: Date,
  locale: "nl-NL" | "en-GB" | "de-DE" = "nl-NL",
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: EUROPE_AMSTERDAM_TZ,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatAmsterdamDate(
  date: Date,
  locale: "nl-NL" | "en-GB" | "de-DE" = "nl-NL",
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: EUROPE_AMSTERDAM_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function formatAmsterdamTime(
  date: Date,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): string {
  return DateTime.fromJSDate(date, { zone: "utc" })
    .setZone(timezone)
    .toFormat("HH:mm");
}

export function utcToLocalDateString(
  date: Date,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): string {
  const formatted = DateTime.fromJSDate(date, { zone: "utc" })
    .setZone(timezone)
    .toISODate();
  if (!formatted) {
    throw new Error(`Unable to convert date ${date.toISOString()} to local date`);
  }
  return formatted;
}

/**
 * Converts a YYYY-MM-DD calendar date into a UTC-midnight JS Date
 * suitable for Prisma `@db.Date` columns without timezone shift.
 */
export function localDateStringToDbDate(localDate: string): Date {
  const match = LOCAL_DATE_REGEX.exec(localDate);
  if (!match) {
    throw new RangeError(`Invalid localDate format "${localDate}", expected YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = DateTime.utc(year, month, day);
  if (!dt.isValid) {
    throw new RangeError(`Invalid calendar date "${localDate}"`);
  }
  return dt.toJSDate();
}

export function parseLocalTimeMinutes(localTime: string): number {
  const match = LOCAL_TIME_REGEX.exec(localTime);
  if (!match) {
    throw new RangeError(`Invalid localTime format "${localTime}", expected HH:mm`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour === 24 && minute === 0) {
    return 24 * 60;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new RangeError(`Out-of-range localTime "${localTime}"`);
  }
  return hour * 60 + minute;
}

/**
 * Returns ISO weekday 1 (Monday) .. 7 (Sunday) for a YYYY-MM-DD local date.
 */
export function getIsoDayOfWeek(
  localDate: string,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): number {
  const match = LOCAL_DATE_REGEX.exec(localDate);
  if (!match) {
    throw new RangeError(`Invalid localDate "${localDate}"`);
  }
  const dt = DateTime.fromObject(
    {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: 12,
    },
    { zone: timezone },
  );
  if (!dt.isValid) {
    throw new RangeError(`Invalid localDate "${localDate}"`);
  }
  return dt.weekday;
}

/**
 * Converts a local wall-clock date + time (HH:mm or 24:00) in the given IANA timezone
 * into a UTC JS Date.
 *
 * DST handling (Europe/Amsterdam):
 * - Spring-forward gap (e.g. 2026-03-29 02:30 does not exist): shifts forward cleanly to 03:00 CEST.
 * - Fall-back overlap (e.g. 2026-10-25 02:30 occurs twice): picks the earlier (CEST) instant;
 *   slot generation steps monotonically in UTC to guarantee unique instants.
 */
export function localDateTimeToUtc(
  localDate: string,
  localTime: string,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): Date {
  const dateMatch = LOCAL_DATE_REGEX.exec(localDate);
  if (!dateMatch) {
    throw new RangeError(`Invalid localDate "${localDate}"`);
  }
  const totalMins = parseLocalTimeMinutes(localTime);
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);

  if (totalMins === 24 * 60) {
    const nextDay = DateTime.fromObject(
      { year, month, day, hour: 0, minute: 0, second: 0, millisecond: 0 },
      { zone: timezone },
    ).plus({ days: 1 });
    return nextDay.toUTC().toJSDate();
  }

  const hour = Math.floor(totalMins / 60);
  const minute = totalMins % 60;

  const candidate = DateTime.fromObject(
    { year, month, day, hour, minute, second: 0, millisecond: 0 },
    { zone: timezone },
  );

  if (!candidate.isValid) {
    throw new RangeError(
      `Invalid local date/time "${localDate} ${localTime}" in zone "${timezone}"`,
    );
  }

  // Detect spring-forward non-existent wall-clock time (Luxon shifts hour forward by +1h,
  // e.g. 02:30 -> 03:30; snap to the exact start of the DST transition hour 03:00 per spec).
  if (candidate.hour !== hour) {
    const snapped = DateTime.fromObject(
      { year, month, day, hour: candidate.hour, minute: 0, second: 0, millisecond: 0 },
      { zone: timezone },
    );
    return snapped.toUTC().toJSDate();
  }

  return candidate.toUTC().toJSDate();
}

/**
 * Resolves a local opening window [openLocalTime, closeLocalTime) on `localDate` into UTC.
 * Supports overnight windows (e.g. 21:00 -> 10:00 next day) accurately across DST transitions.
 */
export function resolveLocalWindowUtc(
  localDate: string,
  openLocalTime: string,
  closeLocalTime: string,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): { openUtc: Date; closeUtc: Date } {
  const openMins = parseLocalTimeMinutes(openLocalTime);
  const closeMins = parseLocalTimeMinutes(closeLocalTime);

  const openUtc = localDateTimeToUtc(localDate, openLocalTime, timezone);

  let closeDate = localDate;
  if (closeMins <= openMins && closeMins !== 24 * 60) {
    const next = DateTime.fromISO(localDate, { zone: timezone }).plus({ days: 1 }).toISODate();
    if (!next) {
      throw new RangeError(`Failed to compute next day for "${localDate}"`);
    }
    closeDate = next;
  }

  const closeUtc = localDateTimeToUtc(closeDate, closeLocalTime, timezone);
  if (closeUtc.getTime() <= openUtc.getTime()) {
    throw new RangeError(
      `Resolved closeUtc (${closeUtc.toISOString()}) must be after openUtc (${openUtc.toISOString()})`,
    );
  }

  return { openUtc, closeUtc };
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/**
 * Adds a signed integer number of calendar days to a YYYY-MM-DD local date,
 * independent of DST clock shifts.
 */
export function addLocalDays(
  localDate: string,
  days: number,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): string {
  const match = LOCAL_DATE_REGEX.exec(localDate);
  if (!match) {
    throw new RangeError(`Invalid localDate format "${localDate}", expected YYYY-MM-DD`);
  }
  const dt = DateTime.fromObject(
    {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: 12,
    },
    { zone: timezone },
  );
  if (!dt.isValid) {
    throw new RangeError(`Invalid calendar date "${localDate}"`);
  }
  const shifted = dt.plus({ days }).toISODate();
  if (!shifted) {
    throw new RangeError(`Unable to shift localDate "${localDate}" by ${days} days`);
  }
  return shifted;
}

export const addDaysToLocalDate = addLocalDays;

/**
 * Enumerates every YYYY-MM-DD local date overlapped by the half-open UTC interval
 * [startUtc, endUtc), capped at `maxDays` to guard against multi-year external blocks.
 */
export function enumerateLocalDatesInUtcInterval(
  startUtc: Date,
  endUtc: Date,
  timezone: string = EUROPE_AMSTERDAM_TZ,
  maxDays = 60,
): string[] {
  const startLocal = utcToLocalDateString(startUtc, timezone);
  if (endUtc.getTime() <= startUtc.getTime()) {
    return [startLocal];
  }
  const inclusiveEndUtc = new Date(endUtc.getTime() - 1);
  const endLocal = utcToLocalDateString(inclusiveEndUtc, timezone);
  const dates: string[] = [startLocal];
  let cursor = startLocal;
  let count = 1;
  while (cursor < endLocal && count < maxDays) {
    cursor = addLocalDays(cursor, 1, timezone);
    dates.push(cursor);
    count += 1;
  }
  return dates;
}

/**
 * Computes the half-open [effectiveStartUtc, effectiveEndUtc) occupied interval
 * including prep and cleaning buffers around a guest session.
 */
export function computeOccupiedInterval(input: {
  guestStartUtc: Date;
  guestEndUtc: Date;
  prepBufferMins: number;
  cleaningBufferMins: number;
}): { effectiveStartUtc: Date; effectiveEndUtc: Date } {
  if (input.guestEndUtc.getTime() <= input.guestStartUtc.getTime()) {
    throw new RangeError("guestEndUtc must be strictly after guestStartUtc");
  }
  if (input.prepBufferMins < 0 || input.cleaningBufferMins < 0) {
    throw new RangeError("Buffer minutes cannot be negative");
  }

  return {
    effectiveStartUtc: addMinutes(input.guestStartUtc, -input.prepBufferMins),
    effectiveEndUtc: addMinutes(input.guestEndUtc, input.cleaningBufferMins),
  };
}

/**
 * Half-open interval overlap check: [aStart, aEnd) && [bStart, bEnd).
 * Adjacent touching intervals (aEnd === bStart) return FALSE.
 */
export function rangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}
