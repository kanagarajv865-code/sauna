import { calculateBpsCents, roundHalfUp } from "@privesauna/shared/money";
import {
  getFacilityLabel,
  normalizeFacilitySlug,
  type PublicLocationDetail,
} from "./storefront-shared";

export type PublicSuiteDetail = PublicLocationDetail["suites"][number];
export type PublicDurationOption = PublicSuiteDetail["durationOptions"][number];

export interface GalleryImageItem {
  url: string;
  alt: string;
  suiteId?: string;
  badge?: string;
}

export interface ResolvedDurationPricing {
  durationMins: number;
  priceCents: number;
  includedGuests: number;
  extraGuestPriceCents: number;
}

export interface ClientQuoteBreakdown {
  durationMins: number;
  guestCount: number;
  includedGuests: number;
  extraGuestCount: number;
  extraGuestPriceCents: number;
  baseDurationPriceCents: number;
  extraGuestsCents: number;
  extrasCents: number;
  discountCents: number;
  subtotalCents: number;
  vatRateBps: number;
  vatCents: number;
  totalCents: number;
}

export interface LocationMinPriceSummary {
  priceCents: number;
  durationMins: number;
  includedGuests: number;
}

export interface DepositBreakdown {
  depositBps: number;
  percentLabel: string;
  depositDueCents: number;
  remainingCents: number;
}

export interface CancellationPolicyTier {
  label: string;
  value: string;
  tone: "sage" | "bronze" | "muted";
}

export function getCancellationPolicyTiers(
  policyType: string,
): readonly CancellationPolicyTier[] | null {
  if (policyType === "CUSTOM") {
    return null;
  }
  if (policyType === "FLEXIBLE") {
    return [
      { label: "Tot 24u vooraf", value: "100% gratis", tone: "sage" },
      { label: "24u – 6u", value: "50% retour", tone: "bronze" },
      { label: "< 6u", value: "Geen restitutie", tone: "muted" },
    ];
  }
  if (policyType === "STRICT") {
    return [
      { label: "Tot 7 dagen", value: "100% gratis", tone: "sage" },
      { label: "7 dagen – 48u", value: "50% retour", tone: "bronze" },
      { label: "< 48u", value: "Geen restitutie", tone: "muted" },
    ];
  }
  return [
    { label: "Tot 48u vooraf", value: "100% gratis", tone: "sage" },
    { label: "48u – 24u", value: "50% retour", tone: "bronze" },
    { label: "< 24u", value: "Geen restitutie", tone: "muted" },
  ];
}

const DEFAULT_NL_VAT_RATE_BPS = 2100;

/**
 * Allows root-relative paths (`/uploads/...`) and http(s) URLs only.
 * Rejects blank strings, protocol-relative URLs (`//evil.com`), and `javascript:` / `data:` URIs.
 */
export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

export function parseGalleryJson(raw: unknown): Array<{ url: string; alt: string }> {
  if (!Array.isArray(raw)) return [];
  const items: Array<{ url: string; alt: string }> = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const url = sanitizeImageUrl(record.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const alt = typeof record.alt === "string" ? record.alt.trim() : "";
    items.push({ url, alt });
  }
  return items;
}

export function parseFaqsJson(raw: unknown): Array<{ question: string; answer: string }> {
  if (!Array.isArray(raw)) return [];
  const items: Array<{ question: string; answer: string }> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const question = typeof record.question === "string" ? record.question.trim() : "";
    const answer = typeof record.answer === "string" ? record.answer.trim() : "";
    if (!question || !answer) continue;
    items.push({ question, answer });
  }
  return items;
}

/**
 * Builds the deduplicated gallery sequence for a location detail page:
 * 1. Location cover image (if valid)
 * 2. Location gallery images (deduplicated)
 * 3. Active suite cover images (deduplicated, tagged with suiteId & badge)
 */
export function buildLocationGalleryImages(
  location: Pick<PublicLocationDetail, "name" | "coverImageUrl" | "gallery" | "suites">,
): GalleryImageItem[] {
  const result: GalleryImageItem[] = [];
  const indexByUrl = new Map<string, number>();

  const pushImage = (item: GalleryImageItem) => {
    const url = sanitizeImageUrl(item.url);
    if (!url) return;
    const existingIdx = indexByUrl.get(url);
    if (existingIdx !== undefined) {
      const existing = result[existingIdx]!;
      if (!existing.suiteId && item.suiteId) {
        existing.suiteId = item.suiteId;
        if (!existing.badge && item.badge) {
          existing.badge = item.badge;
        }
      }
      return;
    }
    indexByUrl.set(url, result.length);
    result.push({
      ...item,
      url,
      alt: item.alt.trim() || location.name,
    });
  };

  if (location.coverImageUrl) {
    pushImage({
      url: location.coverImageUrl,
      alt: location.name,
    });
  }

  for (const photo of location.gallery) {
    pushImage({
      url: photo.url,
      alt: photo.alt || location.name,
    });
  }

  for (const suite of location.suites) {
    if (suite.coverImageUrl) {
      pushImage({
        url: suite.coverImageUrl,
        alt: `${suite.name} — ${location.name}`,
        suiteId: suite.id,
        badge: suite.name,
      });
    }
  }

  return result;
}

export function dedupeFacilities(facilities: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of facilities) {
    const normalized = normalizeFacilitySlug(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(normalized);
  }
  return unique;
}

/**
 * Merges location-level facilities with any facilities present on active suites
 * so suite amenities are never missing from the location overview and never duplicated.
 */
export function collectLocationAmenities(
  location: Pick<PublicLocationDetail, "facilities" | "suites">,
): Array<{ slug: string; label: string }> {
  const merged = dedupeFacilities([
    ...location.facilities,
    ...location.suites.flatMap((suite) => suite.facilities),
  ]);
  return merged
    .map((slug) => ({ slug, label: getFacilityLabel(slug) }))
    .filter((item) => item.label.length > 0);
}

export function getEffectiveDurationOptions(suite: PublicSuiteDetail): ResolvedDurationPricing[] {
  if (suite.durationOptions.length > 0) {
    return [...suite.durationOptions]
      .sort((a, b) => a.durationMins - b.durationMins)
      .map((opt) => ({
        durationMins: opt.durationMins,
        priceCents: opt.priceCents,
        includedGuests: opt.includedGuests,
        extraGuestPriceCents: opt.extraGuestPriceCents,
      }));
  }

  return [
    {
      durationMins: suite.minDurationMins,
      priceCents: suite.basePriceCents,
      includedGuests: suite.includedGuests,
      extraGuestPriceCents: suite.extraGuestPriceCents,
    },
  ];
}

export function getSuiteMinPriceOption(suite: PublicSuiteDetail): ResolvedDurationPricing {
  const options = getEffectiveDurationOptions(suite);
  return options.reduce((min, opt) => (opt.priceCents < min.priceCents ? opt : min), options[0]!);
}

export function getSuiteMinPriceCents(suite: PublicSuiteDetail): number {
  return getSuiteMinPriceOption(suite).priceCents;
}

export function getLocationMinPriceSummary(
  location: Pick<PublicLocationDetail, "suites">,
): LocationMinPriceSummary | null {
  if (location.suites.length === 0) return null;
  let best: LocationMinPriceSummary | null = null;
  for (const suite of location.suites) {
    const cheapest = getSuiteMinPriceOption(suite);
    if (cheapest.priceCents <= 0) continue;
    if (
      best === null ||
      cheapest.priceCents < best.priceCents ||
      (cheapest.priceCents === best.priceCents && cheapest.durationMins < best.durationMins)
    ) {
      best = {
        priceCents: cheapest.priceCents,
        durationMins: cheapest.durationMins,
        includedGuests: cheapest.includedGuests,
      };
    }
  }
  return best;
}

export function resolveDurationPricing(
  suite: PublicSuiteDetail,
  durationMins: number,
): ResolvedDurationPricing {
  const matching = suite.durationOptions.find((opt) => opt.durationMins === durationMins);
  if (matching) {
    return {
      durationMins: matching.durationMins,
      priceCents: matching.priceCents,
      includedGuests: matching.includedGuests,
      extraGuestPriceCents: matching.extraGuestPriceCents,
    };
  }

  return {
    durationMins,
    priceCents: roundHalfUp((suite.basePriceCents * durationMins) / Math.max(1, suite.minDurationMins)),
    includedGuests: suite.includedGuests,
    extraGuestPriceCents: suite.extraGuestPriceCents,
  };
}

/**
 * Mirrors `@privesauna/booking-engine`'s `calculateSuiteQuote` exactly so the UI
 * never displays stale prices across suite/duration/guest transitions while the
 * authoritative server quote is being fetched.
 */
export function computeClientQuotePreview(input: {
  suite: PublicSuiteDetail;
  durationMins: number;
  guestCount: number;
  extrasCents?: number;
  discountCents?: number;
  vatRateBps?: number;
}): ClientQuoteBreakdown {
  const { suite, durationMins, guestCount } = input;
  const extrasCents = Math.max(0, Math.round(input.extrasCents ?? 0));
  const discountCents = Math.max(0, Math.round(input.discountCents ?? 0));
  const vatRateBps = input.vatRateBps ?? DEFAULT_NL_VAT_RATE_BPS;

  const resolved = resolveDurationPricing(suite, durationMins);
  const clampedGuests = clampGuestCount(guestCount, suite);
  const extraGuestCount = Math.max(0, clampedGuests - resolved.includedGuests);
  const extraGuestsCents = extraGuestCount * resolved.extraGuestPriceCents;
  const totalCents = Math.max(
    0,
    resolved.priceCents + extraGuestsCents + extrasCents - discountCents,
  );
  const subtotalCents = roundHalfUp((totalCents * 10_000) / (10_000 + vatRateBps));
  const vatCents = totalCents - subtotalCents;

  return {
    durationMins,
    guestCount: clampedGuests,
    includedGuests: resolved.includedGuests,
    extraGuestCount,
    extraGuestPriceCents: resolved.extraGuestPriceCents,
    baseDurationPriceCents: resolved.priceCents,
    extraGuestsCents,
    extrasCents,
    discountCents,
    subtotalCents,
    vatRateBps,
    vatCents,
    totalCents,
  };
}

export function clampGuestCount(
  requestedGuests: number | undefined,
  suite: Pick<PublicSuiteDetail, "minGuests" | "maxGuests" | "includedGuests">,
): number {
  const min = Math.max(1, suite.minGuests);
  const max = Math.max(min, suite.maxGuests);
  const fallback = Math.min(Math.max(2, min), max);
  if (requestedGuests === undefined || !Number.isInteger(requestedGuests)) {
    return fallback;
  }
  return Math.min(Math.max(requestedGuests, min), max);
}

export function resolveInitialDurationMins(
  suite: PublicSuiteDetail,
  requestedDurationMins?: number,
): number {
  const options = getEffectiveDurationOptions(suite);
  if (
    requestedDurationMins !== undefined &&
    options.some((opt) => opt.durationMins === requestedDurationMins)
  ) {
    return requestedDurationMins;
  }
  return options[0]?.durationMins ?? suite.minDurationMins;
}

/**
 * Formats a duration in minutes cleanly in Dutch without floating-point artifacts.
 * Examples: 45 -> "45 min", 90 -> "1,5 uur", 120 -> "2 uur", 75 -> "1 uur 15 min".
 */
export function formatDurationLabel(durationMins: number): string {
  const mins = Math.max(0, Math.round(durationMins));
  if (mins < 60) {
    return `${mins} min`;
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem === 0) {
    return `${hours} uur`;
  }
  if (rem === 30) {
    return `${hours},5 uur`;
  }
  return `${hours} uur ${rem} min`;
}

export function formatGuestCapacity(minGuests: number, maxGuests: number): string {
  const min = Math.max(1, minGuests);
  const max = Math.max(min, maxGuests);
  if (min === max) {
    return `${max} ${max === 1 ? "gast" : "gasten"}`;
  }
  return `${min}–${max} gasten`;
}

export function formatDepositPercentage(depositBps: number): string | null {
  if (!Number.isFinite(depositBps) || depositBps <= 0 || depositBps >= 10_000) {
    return null;
  }
  const pct = depositBps / 100;
  if (depositBps % 100 === 0) {
    return `${pct.toFixed(0)}%`;
  }
  return `${pct.toLocaleString("nl-NL", { maximumFractionDigits: 2 })}%`;
}

export function computeDepositBreakdown(
  totalCents: number,
  depositBps: number,
): DepositBreakdown | null {
  const percentLabel = formatDepositPercentage(depositBps);
  if (!percentLabel || totalCents <= 0) {
    return null;
  }
  const depositDueCents = calculateBpsCents(totalCents, depositBps);
  if (depositDueCents <= 0 || depositDueCents >= totalCents) {
    return null;
  }
  return {
    depositBps,
    percentLabel,
    depositDueCents,
    remainingCents: totalCents - depositDueCents,
  };
}

export function formatUnavailableReason(reason: string | null | undefined): string {
  switch (reason) {
    case "CLOSED_ON_DATE":
      return "Deze suite is op de gekozen datum gesloten. Kies gerust een andere datum of suite.";
    case "CALENDAR_SYNC_UNHEALTHY":
      return "De live agenda van deze suite wordt momenteel bijgewerkt. Probeer het over enkele minuten opnieuw.";
    case "SUITE_INACTIVE":
      return "Deze suite is momenteel tijdelijk niet boekbaar. Kies een andere suite op deze locatie.";
    case "LOCATION_INACTIVE":
      return "Deze locatie is momenteel niet boekbaar.";
    default:
      if (reason && !/^[A-Z0-9_]+$/.test(reason)) {
        return reason;
      }
      return "Geen vrije tijdslots meer op deze datum. Kies gerust een andere dag of duur.";
  }
}

export function isValidLocalDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function parseRequestedBookingDate(
  raw: string | string[] | undefined,
  minDate: string,
  fallbackDate: string,
): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (!candidate || !isValidLocalDateString(candidate)) {
    return fallbackDate;
  }
  if (candidate < minDate) {
    return fallbackDate;
  }
  return candidate;
}
