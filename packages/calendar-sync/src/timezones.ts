import { DateTime } from "luxon";

/**
 * Common Microsoft Windows timezone names (used by Outlook / Exchange / Microsoft Graph
 * and Outlook-exported `.ics` TZID parameters) mapped to canonical IANA identifiers.
 */
const WINDOWS_TO_IANA_TZ: Record<string, string> = {
  "utc": "utc",
  "etc/utc": "utc",
  "gmt": "utc",
  "coordinated universal time": "utc",
  "w. europe standard time": "Europe/Amsterdam",
  "romance standard time": "Europe/Paris",
  "central europe standard time": "Europe/Budapest",
  "central european standard time": "Europe/Warsaw",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "fle standard time": "Europe/Kyiv",
  "gtb standard time": "Europe/Bucharest",
  "e. europe standard time": "Europe/Chisinau",
  "russian standard time": "Europe/Moscow",
  "turkey standard time": "Europe/Istanbul",
  "eastern standard time": "America/New_York",
  "central standard time": "America/Chicago",
  "mountain standard time": "America/Denver",
  "pacific standard time": "America/Los_Angeles",
  "atlantic standard time": "America/Halifax",
  "sa western standard time": "America/La_Paz",
  "e. south america standard time": "America/Sao_Paulo",
  "tokyo standard time": "Asia/Tokyo",
  "china standard time": "Asia/Shanghai",
  "singapore standard time": "Asia/Singapore",
  "india standard time": "Asia/Kolkata",
  "arabian standard time": "Asia/Dubai",
  "aus eastern standard time": "Australia/Sydney",
  "new zealand standard time": "Pacific/Auckland",
};

/**
 * Resolves an IANA, Windows, or prefixed iCal TZID (e.g. `/mozilla.org/.../Europe/Amsterdam`)
 * into a Luxon-valid timezone name, falling back to `fallbackZone` when unrecognized.
 */
export function resolveCalendarTimezone(
  rawZone: string | null | undefined,
  fallbackZone: string,
): string {
  if (!rawZone) return fallbackZone;
  let cleaned = rawZone.trim().replace(/^["']|["']$/g, "").trim();
  if (!cleaned) return fallbackZone;

  const lower = cleaned.toLowerCase();
  const winMapped = WINDOWS_TO_IANA_TZ[lower];
  if (winMapped) {
    return winMapped;
  }

  // Strip vendor prefixes like `/mozilla.org/20050126_1/Europe/Amsterdam`
  if (cleaned.startsWith("/")) {
    const ianaMatch = cleaned.match(/\/([A-Za-z]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/);
    if (ianaMatch?.[1]) {
      cleaned = ianaMatch[1];
    }
  }

  if (DateTime.fromMillis(0, { zone: cleaned }).isValid) {
    return cleaned;
  }

  return fallbackZone;
}

const EIGENSAUNA_ICAL_UID_REGEX =
  /^(?:eigensauna|privesauna)-booking-([a-zA-Z0-9_-]+)@(?:eigensauna|privesauna)\.nl$/i;

/**
 * Extracts our booking ID when an external calendar re-exports our outbound `.ics` feed
 * (stripping custom `X-EIGENSAUNA-BOOKING-ID` properties while preserving RFC 5545 `UID`).
 */
export function extractEigenSaunaBookingIdFromUid(
  uid: string | null | undefined,
): string | null {
  if (!uid) return null;
  const match = uid.trim().match(EIGENSAUNA_ICAL_UID_REGEX);
  return match?.[1] ?? null;
}
