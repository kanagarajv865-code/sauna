export const EUROPE_AMSTERDAM_TZ = "Europe/Amsterdam" as const;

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
