import {
  addLocalDays,
  enumerateLocalDatesInUtcInterval,
  EUROPE_AMSTERDAM_TZ,
  formatAmsterdamTime,
  localDateTimeToUtc,
  utcToLocalDateString,
} from "@privesauna/shared";

export interface PartnerCalendarEventItem {
  id: string;
  kind: string;
  suiteId: string;
  title: string;
  status: string;
  guestStartUtc: string;
  guestEndUtc: string;
}

const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_LOCAL_REGEX = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/;

export function getAmsterdamTodayDateString(now: Date = new Date()): string {
  return utcToLocalDateString(now, EUROPE_AMSTERDAM_TZ);
}

/**
 * Generates `numDays` consecutive YYYY-MM-DD local dates in Europe/Amsterdam.
 * Safely falls back to `fallbackDate` (default today) if `fromDate` is empty or invalid
 * (e.g. while a user clears `<input type="date">`).
 */
export function buildCalendarDays(
  fromDate: string,
  numDays = 7,
  fallbackDate: string = getAmsterdamTodayDateString(),
): string[] {
  let baseDate = fallbackDate;
  if (LOCAL_DATE_REGEX.test(fromDate)) {
    try {
      addLocalDays(fromDate, 0, EUROPE_AMSTERDAM_TZ);
      baseDate = fromDate;
    } catch {
      baseDate = fallbackDate;
    }
  }
  const safeCount = Math.min(Math.max(Math.round(numDays), 1), 14);
  return Array.from({ length: safeCount }, (_, i) =>
    addLocalDays(baseDate, i, EUROPE_AMSTERDAM_TZ),
  );
}

/**
 * Returns every event for `suiteId` whose [guestStartUtc, guestEndUtc) interval
 * overlaps `localDay` in Europe/Amsterdam — fixing UTC date-shift bugs (00:00–01:59 NL)
 * and ensuring overnight / multi-day events appear on every day they occupy.
 */
export function getCalendarEventsForSuiteDay<T extends PartnerCalendarEventItem>(
  events: readonly T[],
  suiteId: string,
  localDay: string,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): T[] {
  return events.filter((ev) => {
    if (ev.suiteId !== suiteId) return false;
    const start = new Date(ev.guestStartUtc);
    const end = new Date(ev.guestEndUtc);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return false;
    }
    const spannedDates = enumerateLocalDatesInUtcInterval(start, end, timezone, 90);
    return spannedDates.includes(localDay);
  });
}

/**
 * Formats an event's start/end time in Europe/Amsterdam for a specific local calendar column.
 */
export function formatCalendarEventTimeForDay(
  guestStartUtc: string,
  guestEndUtc: string,
  localDay: string,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): string {
  const start = new Date(guestStartUtc);
  const end = new Date(guestEndUtc);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "";
  }
  const startDay = utcToLocalDateString(start, timezone);
  const endDay = utcToLocalDateString(end, timezone);

  const startLabel = startDay < localDay ? "00:00" : formatAmsterdamTime(start, timezone);
  const endLabel =
    end.getTime() > start.getTime() && endDay > localDay
      ? "24:00"
      : formatAmsterdamTime(end, timezone);
  if (startLabel === "00:00" && endLabel === "24:00") {
    return "Hele dag";
  }
  return `${startLabel}–${endLabel}`;
}

/**
 * Parses an HTML `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`)
 * in Europe/Amsterdam wall-clock time so partners abroad still block the sauna's local time.
 */
export function parseAmsterdamDateTimeLocal(raw: string): Date | null {
  const match = DATETIME_LOCAL_REGEX.exec(raw.trim());
  if (!match) {
    return null;
  }
  try {
    return localDateTimeToUtc(match[1]!, match[2]!, EUROPE_AMSTERDAM_TZ);
  } catch {
    return null;
  }
}
