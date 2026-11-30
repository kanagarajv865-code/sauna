export const EUROPE_AMSTERDAM_TZ = "Europe/Amsterdam" as const;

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
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/**
 * Formats a UTC Date into a `YYYY-MM-DD` calendar date in the given IANA timezone
 * using native `Intl.DateTimeFormat` (zero Luxon dependency for client bundles).
 */
export function formatIsoLocalDate(
  date: Date,
  timezone: string = EUROPE_AMSTERDAM_TZ,
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}
