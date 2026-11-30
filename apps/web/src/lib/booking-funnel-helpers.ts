import { EUROPE_AMSTERDAM_TZ } from "@privesauna/shared/format";
import {
  formatShortDutchDate,
  groupSlotsByDaypart,
  type QuickDateOption,
  type SlotGroup,
  type SlotItem,
} from "./suite-detail-helpers";

export type { QuickDateOption, SlotGroup, SlotItem };
export { formatShortDutchDate, groupSlotsByDaypart };

export interface CancellationPolicyWindows {
  type: "FLEXIBLE" | "MODERATE" | "STRICT" | "CUSTOM";
  freeCancelHoursBefore: number;
  partialCancelHoursBefore: number;
  partialRefundPercent: number;
}

export interface CancellationTierItem {
  tier: "FULL" | "PARTIAL" | "NONE";
  window: string;
  refund: string;
  tone: "sage" | "ochre" | "terracotta";
}

export interface BookingReceiptInput {
  subtotalCents: number;
  extrasCents: number;
  discountCents?: number;
  vatCents: number;
  totalCents: number;
}

export interface BookingReceiptBreakdown {
  /** VAT-inclusive base + extra guests amount */
  suiteAndGuestsInclVatCents: number;
  /** VAT-inclusive add-on extras */
  extrasCents: number;
  /** VAT-inclusive discount applied so suite + extras - discount === totalCents */
  effectiveDiscountCents: number;
  /** Ex-VAT net total (matches backend booking.subtotalCents) */
  netExclVatCents: number;
  /** 21% NL VAT portion (netExclVatCents + vatCents === totalCents) */
  vatCents: number;
  /** VAT-inclusive all-in total */
  totalCents: number;
}

export interface IcsBookingInput {
  id: string;
  bookingNumber: string;
  locationName: string;
  locationCity: string;
  suiteName: string;
  guestStartUtc: string;
  guestEndUtc: string;
  durationMins: number;
  guestCount: number;
}

const NL_WEEKDAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"] as const;

export function formatDutchDuration(durationMins: number): string {
  if (!Number.isFinite(durationMins) || durationMins <= 0) {
    return "0 min";
  }
  if (durationMins < 60) {
    return `${durationMins} min`;
  }
  const hours = durationMins / 60;
  if (Number.isInteger(hours)) {
    return `${hours} uur`;
  }
  if (durationMins % 30 === 0) {
    return `${hours.toFixed(1).replace(".", ",")} uur`;
  }
  const wholeHours = Math.floor(durationMins / 60);
  const mins = durationMins % 60;
  return `${wholeHours} u ${mins} m`;
}

export function formatDutchLongDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("nl-NL", {
    timeZone: EUROPE_AMSTERDAM_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split("-").map((v) => Number.parseInt(v, 10));
  const [y, m, d] = parts;
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function buildWeekDateOptions(minDateIso: string, count = 7): QuickDateOption[] {
  const total = Math.max(1, Math.min(14, Math.floor(count)));
  const options: QuickDateOption[] = [];

  for (let offset = 0; offset < total; offset++) {
    const isoDate = addDaysIso(minDateIso, offset);
    const parts = isoDate.split("-").map((v) => Number.parseInt(v, 10));
    const [y, m, d] = parts;
    const dt = y && m && d ? new Date(Date.UTC(y, m - 1, d)) : null;

    let label: string;
    if (offset === 0) {
      label = "Vandaag";
    } else if (offset === 1) {
      label = "Morgen";
    } else if (offset === 2) {
      label = "Overmorgen";
    } else {
      label = dt ? (NL_WEEKDAYS[dt.getUTCDay()] ?? isoDate) : isoDate;
    }

    options.push({
      isoDate,
      label,
      sublabel: formatShortDutchDate(isoDate),
    });
  }

  return options;
}

function formatCancellationHoursNl(hours: number): string {
  if (hours >= 72 && hours % 24 === 0) {
    const days = hours / 24;
    return `${days} ${days === 1 ? "dag" : "dagen"}`;
  }
  return `${hours} uur`;
}

/**
 * Mirrors `buildCancellationPolicySnapshot` in `@privesauna/booking-engine` so customer-facing
 * cancellation windows always match the server-enforced refund rules.
 */
export function getCancellationPolicyWindows(
  policyType: string,
  customPolicy?: {
    freeCancelHoursBefore?: number;
    partialCancelHoursBefore?: number;
    partialRefundPercent?: number;
  } | null,
): CancellationPolicyWindows {
  if (policyType === "FLEXIBLE") {
    return {
      type: "FLEXIBLE",
      freeCancelHoursBefore: 24,
      partialCancelHoursBefore: 6,
      partialRefundPercent: 50,
    };
  }
  if (policyType === "STRICT") {
    return {
      type: "STRICT",
      freeCancelHoursBefore: 168,
      partialCancelHoursBefore: 48,
      partialRefundPercent: 50,
    };
  }
  if (policyType === "CUSTOM" && customPolicy && typeof customPolicy === "object") {
    const free =
      typeof customPolicy.freeCancelHoursBefore === "number"
        ? Math.max(0, customPolicy.freeCancelHoursBefore)
        : 48;
    const partial =
      typeof customPolicy.partialCancelHoursBefore === "number"
        ? Math.max(0, customPolicy.partialCancelHoursBefore)
        : 24;
    const percent =
      typeof customPolicy.partialRefundPercent === "number"
        ? Math.min(100, Math.max(0, customPolicy.partialRefundPercent))
        : 50;
    return {
      type: "CUSTOM",
      freeCancelHoursBefore: free,
      partialCancelHoursBefore: partial,
      partialRefundPercent: percent,
    };
  }
  return {
    type: "MODERATE",
    freeCancelHoursBefore: 48,
    partialCancelHoursBefore: 24,
    partialRefundPercent: 50,
  };
}

export function getCancellationTiers(
  policyType: string,
  customPolicy?: {
    freeCancelHoursBefore?: number;
    partialCancelHoursBefore?: number;
    partialRefundPercent?: number;
  } | null,
): CancellationTierItem[] {
  const w = getCancellationPolicyWindows(policyType, customPolicy);
  const freeLabel = formatCancellationHoursNl(w.freeCancelHoursBefore);
  const partialLabel = formatCancellationHoursNl(w.partialCancelHoursBefore);

  const tiers: CancellationTierItem[] = [
    {
      tier: "FULL",
      window: `Tot ${freeLabel} voor aanvang`,
      refund: "100% gratis",
      tone: "sage",
    },
  ];

  if (w.partialRefundPercent > 0 && w.partialCancelHoursBefore < w.freeCancelHoursBefore) {
    tiers.push({
      tier: "PARTIAL",
      window: `${freeLabel} – ${partialLabel} vooraf`,
      refund: `${w.partialRefundPercent}% retour`,
      tone: "ochre",
    });
    tiers.push({
      tier: "NONE",
      window: `< ${partialLabel} vooraf`,
      refund: "Geen restitutie",
      tone: "terracotta",
    });
  } else {
    tiers.push({
      tier: "NONE",
      window: `< ${freeLabel} vooraf`,
      refund: "Geen restitutie",
      tone: "terracotta",
    });
  }

  return tiers;
}

const BACKEND_UNAVAILABLE_REASON_NL: Record<string, string> = {
  CLOSED_ON_DATE:
    "Deze locatie is op de gekozen datum gesloten. Kies eenvoudig een andere dag.",
  CALENDAR_SYNC_UNHEALTHY:
    "De live agenda van deze suite wordt momenteel bijgewerkt. Probeer het later opnieuw of kies een andere suite.",
  SUITE_INACTIVE:
    "Deze suite is momenteel niet beschikbaar voor online reserveringen. Kies een andere suite.",
  LOCATION_INACTIVE:
    "Deze locatie is momenteel niet beschikbaar voor online reserveringen.",
};

export function getUnavailableReasonMessage(reason: string | null | undefined): string {
  if (!reason || !reason.trim()) {
    return "Geen vrije tijdslots meer op deze datum. Kies eenvoudig een volgende dag of een andere duur.";
  }
  const trimmed = reason.trim();
  const mapped = BACKEND_UNAVAILABLE_REASON_NL[trimmed];
  if (mapped) {
    return mapped;
  }
  // Never expose raw backend enum identifiers like UNKNOWN_REASON_CODE to customers.
  if (/^[A-Z0-9_]+$/.test(trimmed)) {
    return "Momenteel niet boekbaar op deze datum. Kies een andere datum of suite.";
  }
  return trimmed;
}

/**
 * Reconciles backend VAT-exclusive `subtotalCents` with VAT-inclusive `extrasCents`,
 * `discountCents`, and `totalCents` so displayed consumer receipt lines always add up
 * cleanly to `totalCents` without double-counting extras or mixing ex-VAT/incl-VAT figures.
 */
export function computeBookingReceiptBreakdown(
  input: BookingReceiptInput,
): BookingReceiptBreakdown {
  const totalCents = Math.max(0, Math.round(input.totalCents));
  const extrasCents = Math.max(0, Math.round(input.extrasCents));
  const rawDiscountCents = Math.max(0, Math.round(input.discountCents ?? 0));
  const grossBeforeDiscountCents = totalCents + rawDiscountCents;
  const suiteAndGuestsInclVatCents = Math.max(0, grossBeforeDiscountCents - extrasCents);
  const effectiveDiscountCents = Math.max(
    0,
    suiteAndGuestsInclVatCents + extrasCents - totalCents,
  );
  const vatCents = Math.max(0, Math.round(input.vatCents));
  const netExclVatCents = Math.max(0, Math.round(input.subtotalCents));

  return {
    suiteAndGuestsInclVatCents,
    extrasCents,
    effectiveDiscountCents,
    netExclVatCents,
    vatCents,
    totalCents,
  };
}

function formatIcsUtc(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // Keep printable ASCII/Unicode, tab (9), and LF (10); drop all other C0 control chars & DEL (127).
    if (code === 9 || code === 10 || (code >= 32 && code !== 127)) {
      out += input[i]!;
    }
  }
  return out;
}

/**
 * Escapes RFC 5545 TEXT values, neutralizing CR/LF/CRLF property injection and unsafe control chars.
 */
export function escapeIcsText(value: string): string {
  return stripControlChars(value.replace(/\r\n/g, "\n").replace(/\r/g, "\n"))
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

export function buildBookingIcs(booking: IcsBookingInput, now: Date = new Date()): string {
  const safeUid = booking.id.replace(/[^a-zA-Z0-9._-]/g, "") || "booking";
  const summary = `EigenSauna — ${booking.locationName} (${booking.suiteName})`;
  const description = [
    `Boekingsnummer: ${booking.bookingNumber}`,
    `Suite: ${booking.suiteName}`,
    `Gasten: ${booking.guestCount}`,
    `Duur: ${formatDutchDuration(booking.durationMins)}`,
  ].join("\n");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EigenSauna//Booking//NL",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${safeUid}@eigensauna.nl`,
    `DTSTAMP:${formatIcsUtc(now.toISOString())}`,
    `DTSTART:${formatIcsUtc(booking.guestStartUtc)}`,
    `DTEND:${formatIcsUtc(booking.guestEndUtc)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(`${booking.locationName}, ${booking.locationCity}`)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

/**
 * WAI-ARIA radiogroup keyboard navigation helper (Arrow keys wrap; Home/End jump to bounds).
 */
export function getNextRadiogroupIndex(
  currentIndex: number,
  length: number,
  key: string,
): number | null {
  if (length <= 0) return null;
  const safeCurrent = Math.min(Math.max(0, currentIndex), length - 1);

  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (safeCurrent + 1) % length;
    case "ArrowLeft":
    case "ArrowUp":
      return (safeCurrent - 1 + length) % length;
    case "Home":
      return 0;
    case "End":
      return length - 1;
    default:
      return null;
  }
}

export const MAX_CHECKOUT_NOTES_LENGTH = 500;

export interface CheckoutFieldErrors {
  name?: "required";
  email?: "invalid";
  phone?: "invalid";
  terms?: "required";
}

export function validateCheckoutFields(input: {
  name: string;
  email: string;
  phone: string;
  acceptedTerms: boolean;
}): CheckoutFieldErrors {
  const errors: CheckoutFieldErrors = {};
  if (input.name.trim().length < 2) {
    errors.name = "required";
  }
  const trimmedEmail = input.email.trim();
  if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    errors.email = "invalid";
  }
  const trimmedPhone = input.phone.trim();
  if (trimmedPhone && trimmedPhone.replace(/[^0-9]/g, "").length < 8) {
    errors.phone = "invalid";
  }
  if (!input.acceptedTerms) {
    errors.terms = "required";
  }
  return errors;
}
