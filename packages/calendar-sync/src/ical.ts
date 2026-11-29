import { DateTime } from "luxon";
import { EUROPE_AMSTERDAM_TZ } from "@privesauna/shared";

export interface ParsedIcalEvent {
  uid: string;
  externalEventId: string;
  summary: string | null;
  startUtc: Date;
  endUtc: Date;
  isBusy: boolean;
  isCancelled: boolean;
  linkedBookingId: string | null;
}

interface RawVEvent {
  uid: string;
  summary: string | null;
  status: string | null;
  transp: string | null;
  dtStartRaw: string | null;
  dtStartParams: Record<string, string>;
  dtEndRaw: string | null;
  dtEndParams: Record<string, string>;
  durationRaw: string | null;
  rruleRaw: string | null;
  exdates: Array<{ raw: string; params: Record<string, string> }>;
  recurrenceIdRaw: string | null;
  recurrenceIdParams: Record<string, string>;
  linkedBookingId: string | null;
}

const WEEKDAY_MAP: Record<string, number> = {
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
  SU: 7,
};

function unfoldIcalLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  const unfolded: string[] = [];

  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function unescapeIcalText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function parseContentLine(line: string): {
  name: string;
  params: Record<string, string>;
  value: string;
} | null {
  const colonIdx = line.indexOf(":");
  if (colonIdx === -1) return null;

  const left = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const segments = left.split(";");
  const name = (segments[0] ?? "").trim().toUpperCase();
  const params: Record<string, string> = {};

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i]!;
    const eqIdx = seg.indexOf("=");
    if (eqIdx !== -1) {
      const k = seg.slice(0, eqIdx).trim().toUpperCase();
      const v = seg
        .slice(eqIdx + 1)
        .trim()
        .replace(/^"|"$/g, "");
      params[k] = v;
    }
  }

  return { name, params, value };
}

function parseIcalDateTime(
  rawValue: string,
  params: Record<string, string>,
  fallbackZone: string,
): { dt: DateTime; isAllDay: boolean } | null {
  const value = rawValue.trim();
  const tzid = params.TZID ?? fallbackZone;
  const isDateOnly = params.VALUE === "DATE" || /^\d{8}$/.test(value);

  if (isDateOnly) {
    const m = value.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return null;
    const dt = DateTime.fromObject(
      {
        year: Number(m[1]),
        month: Number(m[2]),
        day: Number(m[3]),
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      },
      { zone: tzid },
    );
    return dt.isValid ? { dt, isAllDay: true } : null;
  }

  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;

  const isUtc = m[7] === "Z";
  const zone = isUtc ? "utc" : tzid;
  const dt = DateTime.fromObject(
    {
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      hour: Number(m[4]),
      minute: Number(m[5]),
      second: Number(m[6]),
      millisecond: 0,
    },
    { zone },
  );

  if (dt.isValid) {
    return { dt, isAllDay: false };
  }

  // Fallback to default timezone if unknown Windows/custom TZID was provided
  const fallback = DateTime.fromObject(
    {
      year: Number(m[1]),
      month: Number(m[2]),
      day: Number(m[3]),
      hour: Number(m[4]),
      minute: Number(m[5]),
      second: Number(m[6]),
      millisecond: 0,
    },
    { zone: fallbackZone },
  );
  return fallback.isValid ? { dt: fallback, isAllDay: false } : null;
}

function parseIcalDurationMs(raw: string): number | null {
  const m = raw.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const weeks = Number(m[2] ?? 0);
  const days = Number(m[3] ?? 0);
  const hours = Number(m[4] ?? 0);
  const minutes = Number(m[5] ?? 0);
  const seconds = Number(m[6] ?? 0);
  const totalSeconds =
    weeks * 7 * 86400 + days * 86400 + hours * 3600 + minutes * 60 + seconds;
  return sign * totalSeconds * 1000;
}

interface ParsedRRule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY";
  interval: number;
  count: number | null;
  untilUtc: DateTime | null;
  byDay: number[] | null;
}

function parseRRule(raw: string, fallbackZone: string): ParsedRRule | null {
  const parts = raw.split(";");
  const map: Record<string, string> = {};
  for (const part of parts) {
    const [k, v] = part.split("=");
    if (k && v) {
      map[k.trim().toUpperCase()] = v.trim().toUpperCase();
    }
  }

  const freq = map.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") {
    return null;
  }

  const interval = Math.max(1, Number(map.INTERVAL ?? "1") || 1);
  const count = map.COUNT ? Math.max(1, Number(map.COUNT) || 1) : null;
  let untilUtc: DateTime | null = null;
  if (map.UNTIL) {
    const parsedUntil = parseIcalDateTime(map.UNTIL, {}, fallbackZone);
    if (parsedUntil) {
      untilUtc = parsedUntil.isAllDay
        ? parsedUntil.dt.endOf("day").toUTC()
        : parsedUntil.dt.toUTC();
    }
  }

  let byDay: number[] | null = null;
  if (map.BYDAY) {
    const days = map.BYDAY.split(",")
      .map((token) => WEEKDAY_MAP[token.replace(/^[+-]?\d+/, "")])
      .filter((d): d is number => typeof d === "number");
    if (days.length > 0) {
      byDay = [...new Set(days)].sort((a, b) => a - b);
    }
  }

  return { freq, interval, count, untilUtc, byDay };
}

function expandOccurrences(
  baseStart: DateTime,
  rrule: ParsedRRule,
  windowEndUtc: DateTime,
): DateTime[] {
  const maxEnd =
    rrule.untilUtc && rrule.untilUtc.toMillis() < windowEndUtc.toMillis()
      ? rrule.untilUtc
      : windowEndUtc;
  const maxOccurrences = Math.min(rrule.count ?? 500, 500);
  const results: DateTime[] = [];

  if (rrule.freq === "DAILY") {
    let cursor = baseStart;
    while (results.length < maxOccurrences && cursor.toUTC().toMillis() <= maxEnd.toMillis()) {
      results.push(cursor);
      cursor = cursor.plus({ days: rrule.interval });
    }
    return results;
  }

  if (rrule.freq === "WEEKLY") {
    const targetDays = rrule.byDay ?? [baseStart.weekday];
    const startOfBaseWeek = baseStart.startOf("week"); // Monday 00:00 in baseStart zone
    let weekOffset = 0;

    while (results.length < maxOccurrences && weekOffset < 300) {
      const weekMonday = startOfBaseWeek.plus({ weeks: weekOffset * rrule.interval });
      if (weekMonday.toUTC().toMillis() > maxEnd.toMillis()) {
        break;
      }

      for (const weekday of targetDays) {
        const candidate = weekMonday
          .plus({ days: weekday - 1 })
          .set({
            hour: baseStart.hour,
            minute: baseStart.minute,
            second: baseStart.second,
            millisecond: 0,
          });

        if (candidate.toMillis() < baseStart.toMillis()) {
          continue;
        }
        if (candidate.toUTC().toMillis() > maxEnd.toMillis()) {
          return results;
        }
        results.push(candidate);
        if (results.length >= maxOccurrences) {
          return results;
        }
      }
      weekOffset += 1;
    }
    return results;
  }

  // MONTHLY
  let monthOffset = 0;
  while (results.length < maxOccurrences && monthOffset < 120) {
    const candidate = baseStart.plus({ months: monthOffset * rrule.interval });
    if (candidate.toUTC().toMillis() > maxEnd.toMillis()) {
      break;
    }
    results.push(candidate);
    monthOffset += 1;
  }
  return results;
}

export const MAX_ICAL_RAW_VEVENTS = 2_000;
export const MAX_ICAL_EMITTED_EVENTS = 5_000;

/**
 * Parses an RFC 5545 iCalendar string into normalized UTC events within
 * `[windowStartUtc, windowEndUtc]`, expanding RRULEs, applying EXDATE exclusions,
 * honoring RECURRENCE-ID overrides, ignoring TRANSP:TRANSPARENT (free) and STATUS:CANCELLED.
 */
export function parseIcalFeed(
  rawIcs: string,
  options?: {
    windowStartUtc?: Date;
    windowEndUtc?: Date;
    defaultTimezone?: string;
    maxRawEvents?: number;
    maxEmittedEvents?: number;
  },
): ParsedIcalEvent[] {
  const defaultZone = options?.defaultTimezone ?? EUROPE_AMSTERDAM_TZ;
  const maxRawEvents = options?.maxRawEvents ?? MAX_ICAL_RAW_VEVENTS;
  const maxEmittedEvents = options?.maxEmittedEvents ?? MAX_ICAL_EMITTED_EVENTS;
  const now = new Date();
  const windowStart = DateTime.fromJSDate(
    options?.windowStartUtc ?? new Date(now.getTime() - 24 * 60 * 60_000),
    { zone: "utc" },
  );
  const windowEnd = DateTime.fromJSDate(
    options?.windowEndUtc ?? new Date(now.getTime() + 180 * 24 * 60 * 60_000),
    { zone: "utc" },
  );

  const lines = unfoldIcalLines(rawIcs);
  const rawEvents: RawVEvent[] = [];
  let current: RawVEvent | null = null;
  let inAlarm = false;

  for (const line of lines) {
    const upper = line.trim().toUpperCase();
    if (upper === "BEGIN:VALARM") {
      inAlarm = true;
      continue;
    }
    if (upper === "END:VALARM") {
      inAlarm = false;
      continue;
    }
    if (inAlarm) continue;

    if (upper === "BEGIN:VEVENT") {
      current = {
        uid: "",
        summary: null,
        status: null,
        transp: null,
        dtStartRaw: null,
        dtStartParams: {},
        dtEndRaw: null,
        dtEndParams: {},
        durationRaw: null,
        rruleRaw: null,
        exdates: [],
        recurrenceIdRaw: null,
        recurrenceIdParams: {},
        linkedBookingId: null,
      };
      continue;
    }

    if (upper === "END:VEVENT") {
      if (current && current.uid && current.dtStartRaw && rawEvents.length < maxRawEvents) {
        rawEvents.push(current);
      }
      current = null;
      continue;
    }

    if (!current) continue;

    const parsed = parseContentLine(line);
    if (!parsed) continue;

    switch (parsed.name) {
      case "UID":
        current.uid = parsed.value.trim();
        break;
      case "SUMMARY":
        current.summary = unescapeIcalText(parsed.value.trim());
        break;
      case "STATUS":
        current.status = parsed.value.trim().toUpperCase();
        break;
      case "TRANSP":
        current.transp = parsed.value.trim().toUpperCase();
        break;
      case "DTSTART":
        current.dtStartRaw = parsed.value;
        current.dtStartParams = parsed.params;
        break;
      case "DTEND":
        current.dtEndRaw = parsed.value;
        current.dtEndParams = parsed.params;
        break;
      case "DURATION":
        current.durationRaw = parsed.value;
        break;
      case "RRULE":
        current.rruleRaw = parsed.value;
        break;
      case "EXDATE":
        for (const token of parsed.value.split(",")) {
          if (token.trim()) {
            current.exdates.push({ raw: token.trim(), params: parsed.params });
          }
        }
        break;
      case "RECURRENCE-ID":
        current.recurrenceIdRaw = parsed.value;
        current.recurrenceIdParams = parsed.params;
        break;
      case "X-EIGENSAUNA-BOOKING-ID":
      case "X-PRIVESAUNA-BOOKING-ID":
        current.linkedBookingId = parsed.value.trim() || null;
        break;
      default:
        break;
    }
  }

  // Index RECURRENCE-ID overrides by `${uid}::${recurrenceStartUtcMs}`
  const overrideMap = new Map<string, RawVEvent>();
  const masterAndSingleEvents: RawVEvent[] = [];

  for (const ev of rawEvents) {
    if (ev.recurrenceIdRaw) {
      const rec = parseIcalDateTime(ev.recurrenceIdRaw, ev.recurrenceIdParams, defaultZone);
      if (rec) {
        overrideMap.set(`${ev.uid}::${rec.dt.toUTC().toMillis()}`, ev);
      }
    } else {
      masterAndSingleEvents.push(ev);
    }
  }

  const emitted: ParsedIcalEvent[] = [];

  const emitSingle = (ev: RawVEvent, externalEventId: string) => {
    if (emitted.length >= maxEmittedEvents) return;
    const startParsed = parseIcalDateTime(ev.dtStartRaw!, ev.dtStartParams, defaultZone);
    if (!startParsed) return;

    let endDt: DateTime;
    if (ev.dtEndRaw) {
      const endParsed = parseIcalDateTime(ev.dtEndRaw, ev.dtEndParams, defaultZone);
      if (!endParsed) return;
      endDt = endParsed.dt;
    } else if (ev.durationRaw) {
      const durMs = parseIcalDurationMs(ev.durationRaw);
      if (durMs === null || durMs <= 0) return;
      endDt = startParsed.dt.plus({ milliseconds: durMs });
    } else if (startParsed.isAllDay) {
      endDt = startParsed.dt.plus({ days: 1 });
    } else {
      return;
    }

    const startUtc = startParsed.dt.toUTC();
    const endUtc = endDt.toUTC();
    if (endUtc.toMillis() <= startUtc.toMillis()) return;
    if (endUtc.toMillis() < windowStart.toMillis() || startUtc.toMillis() > windowEnd.toMillis()) {
      return;
    }

    const isCancelled = ev.status === "CANCELLED";
    const isBusy = !isCancelled && ev.transp !== "TRANSPARENT";

    emitted.push({
      uid: ev.uid,
      externalEventId,
      summary: ev.summary,
      startUtc: startUtc.toJSDate(),
      endUtc: endUtc.toJSDate(),
      isBusy,
      isCancelled,
      linkedBookingId: ev.linkedBookingId,
    });
  };

  for (const ev of masterAndSingleEvents) {
    if (!ev.rruleRaw) {
      emitSingle(ev, ev.uid);
      continue;
    }

    const startParsed = parseIcalDateTime(ev.dtStartRaw!, ev.dtStartParams, defaultZone);
    if (!startParsed) continue;

    let durationMs: number;
    if (ev.dtEndRaw) {
      const endParsed = parseIcalDateTime(ev.dtEndRaw, ev.dtEndParams, defaultZone);
      if (!endParsed) continue;
      durationMs = endParsed.dt.toUTC().toMillis() - startParsed.dt.toUTC().toMillis();
    } else if (ev.durationRaw) {
      const parsedDur = parseIcalDurationMs(ev.durationRaw);
      if (parsedDur === null || parsedDur <= 0) continue;
      durationMs = parsedDur;
    } else if (startParsed.isAllDay) {
      durationMs = 24 * 60 * 60_000;
    } else {
      continue;
    }

    if (durationMs <= 0) continue;

    const rrule = parseRRule(ev.rruleRaw, defaultZone);
    if (!rrule) {
      emitSingle(ev, ev.uid);
      continue;
    }

    const excludedUtcMs = new Set<number>();
    for (const ex of ev.exdates) {
      const parsedEx = parseIcalDateTime(ex.raw, ex.params, defaultZone);
      if (parsedEx) {
        excludedUtcMs.add(parsedEx.dt.toUTC().toMillis());
      }
    }

    const occurrences = expandOccurrences(startParsed.dt, rrule, windowEnd);
    const isCancelled = ev.status === "CANCELLED";
    const isBusy = !isCancelled && ev.transp !== "TRANSPARENT";

    for (const occStart of occurrences) {
      if (emitted.length >= maxEmittedEvents) {
        break;
      }
      const occStartUtc = occStart.toUTC();
      const occKey = `${ev.uid}::${occStartUtc.toMillis()}`;

      if (excludedUtcMs.has(occStartUtc.toMillis())) {
        continue;
      }

      const override = overrideMap.get(occKey);
      if (override) {
        overrideMap.delete(occKey);
        emitSingle(override, `${ev.uid}#${occStartUtc.toFormat("yyyyMMdd'T'HHmmss'Z'")}`);
        continue;
      }

      const occEndUtc = occStartUtc.plus({ milliseconds: durationMs });
      if (
        occEndUtc.toMillis() < windowStart.toMillis() ||
        occStartUtc.toMillis() > windowEnd.toMillis()
      ) {
        continue;
      }

      emitted.push({
        uid: ev.uid,
        externalEventId: `${ev.uid}#${occStartUtc.toFormat("yyyyMMdd'T'HHmmss'Z'")}`,
        summary: ev.summary,
        startUtc: occStartUtc.toJSDate(),
        endUtc: occEndUtc.toJSDate(),
        isBusy,
        isCancelled,
        linkedBookingId: ev.linkedBookingId,
      });
    }
  }

  // Emit any standalone RECURRENCE-ID overrides whose master was outside/missing
  for (const [, override] of overrideMap) {
    emitSingle(override, `${override.uid}#override-${override.recurrenceIdRaw ?? "1"}`);
  }

  return emitted;
}

function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    // Keep TAB (0x09), LF (0x0a), CR (0x0d) so line breaks are escaped properly below.
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    out += value[i];
  }
  return out;
}

function escapeIcalText(value: string): string {
  return stripControlChars(value)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

function formatIcalUtc(date: Date): string {
  return DateTime.fromJSDate(date, { zone: "utc" }).toFormat("yyyyMMdd'T'HHmmss'Z'");
}

/**
 * Generates an optional read-only outbound `.ics` feed for partners who want to
 * subscribe an external calendar tool to a suite's EigenSauna bookings.
 * Omits sensitive customer PII (shows booking number, first name, guest count).
 */
export function generateOutboundIcalFeed(input: {
  suiteName: string;
  locationName: string;
  bookings: ReadonlyArray<{
    id: string;
    bookingNumber: string;
    customerName: string;
    guestCount: number;
    guestStartUtc: Date;
    guestEndUtc: Date;
    updatedAt: Date;
  }>;
  now?: Date;
}): string {
  const dtStamp = formatIcalUtc(input.now ?? new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EigenSauna//Suite Calendar Feed//NL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcalText(`EigenSauna — ${input.locationName} (${input.suiteName})`)}`,
    "X-WR-TIMEZONE:Europe/Amsterdam",
  ];

  for (const b of input.bookings) {
    const firstName = b.customerName.trim().split(/\s+/)[0] ?? "Gast";
    lines.push(
      "BEGIN:VEVENT",
      `UID:eigensauna-booking-${b.id}@eigensauna.nl`,
      `DTSTAMP:${dtStamp}`,
      `LAST-MODIFIED:${formatIcalUtc(b.updatedAt)}`,
      `DTSTART:${formatIcalUtc(b.guestStartUtc)}`,
      `DTEND:${formatIcalUtc(b.guestEndUtc)}`,
      `SUMMARY:${escapeIcalText(`EigenSauna ${b.bookingNumber} — ${firstName} (${b.guestCount}p)`)}`,
      `DESCRIPTION:${escapeIcalText(`Reservering ${b.bookingNumber} via EigenSauna (${b.guestCount} gasten).`)}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      `X-EIGENSAUNA-BOOKING-ID:${b.id}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
