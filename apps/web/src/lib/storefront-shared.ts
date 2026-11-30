import { roundHalfUp } from "@privesauna/shared/money";

export interface FacilityOption {
  slug: string;
  label: string;
}

export const FACILITY_OPTIONS: readonly FacilityOption[] = [
  { slug: "finse_sauna", label: "Finse sauna" },
  { slug: "jacuzzi", label: "Jacuzzi" },
  { slug: "zwembad", label: "Zwembad" },
  { slug: "infrarood", label: "Infrarood" },
  { slug: "stoombad", label: "Stoombad" },
  { slug: "buiten", label: "Buiten" },
  { slug: "overnachting", label: "Overnachting" },
  { slug: "massage", label: "Massage" },
  { slug: "romantisch", label: "Romantisch" },
  { slug: "luxe", label: "Luxe" },
] as const;

const FACILITY_LABELS = new Map<string, string>(
  FACILITY_OPTIONS.map((f) => [f.slug, f.label]),
);

export function normalizeFacilitySlug(slug: string): string {
  return slug
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

export function getFacilityLabel(slug: string): string {
  const normalized = normalizeFacilitySlug(slug);
  if (!normalized) return "";
  const known = FACILITY_LABELS.get(normalized);
  if (known) return known;
  const humanized = normalized.replace(/_/g, " ");
  return humanized.charAt(0).toUpperCase() + humanized.slice(1);
}

export function formatDurationLabel(durationMins: number): string {
  if (durationMins <= 0) return "0 min";
  if (durationMins < 60) return `${durationMins} min`;
  const totalTenths = Math.round((durationMins / 60) * 10);
  const wholeHours = Math.floor(totalTenths / 10);
  const remainderTenths = totalTenths % 10;
  if (remainderTenths === 0) {
    return `${wholeHours} uur`;
  }
  return `${wholeHours},${remainderTenths} uur`;
}

/**
 * Formats a partial deposit percentage from basis points (1..9999).
 * Returns null for 0 bps (no deposit) and 10000+ bps (full upfront payment, not a partial deposit).
 */
export function formatDepositLabel(depositBps: number): string | null {
  if (depositBps <= 0 || depositBps >= 10000) return null;
  const pct = depositBps / 100;
  const formatted = Number.isInteger(pct)
    ? String(pct)
    : pct
        .toFixed(2)
        .replace(/\.?0+$/, "")
        .replace(".", ",");
  return `${formatted}% aanbetaling`;
}

export function formatShortDutchDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Picks up to `limit` well-spaced unique slot start times (HH:mm) across the day
 * so search results show morning/afternoon/evening choices instead of 4 consecutive 30m ticks.
 */
export function pickPreviewSlots(slotTimes: readonly string[], limit = 4): string[] {
  if (limit <= 0) return [];
  const unique = [...new Set(slotTimes)].sort();
  if (unique.length <= limit) return unique;
  if (limit === 1) return unique.slice(0, 1);
  const picked: string[] = [];
  for (let i = 0; i < limit; i++) {
    const idx = Math.round((i * (unique.length - 1)) / (limit - 1));
    const candidate = unique[idx];
    if (candidate && !picked.includes(candidate)) {
      picked.push(candidate);
    }
  }
  return picked;
}

const NL_MAP_BOUNDS = {
  minLat: 50.72,
  maxLat: 53.58,
  minLng: 3.32,
  maxLng: 7.22,
};

export function projectNetherlandsPercent(
  lat: number,
  lng: number,
): { leftPct: number; topPct: number } {
  const left =
    ((lng - NL_MAP_BOUNDS.minLng) / (NL_MAP_BOUNDS.maxLng - NL_MAP_BOUNDS.minLng)) * 84 + 8;
  const top =
    ((NL_MAP_BOUNDS.maxLat - lat) / (NL_MAP_BOUNDS.maxLat - NL_MAP_BOUNDS.minLat)) * 82 + 7;
  return {
    leftPct: Math.min(92, Math.max(8, left)),
    topPct: Math.min(86, Math.max(8, top)),
  };
}

export function matchFacilitySlugsByTerm(term: string): string[] {
  const normalized = term.trim().toLowerCase();
  if (!normalized || normalized.length < 3) return [];
  return FACILITY_OPTIONS.filter(
    (f) =>
      f.slug.includes(normalized) ||
      f.label.toLowerCase().includes(normalized),
  ).map((f) => f.slug);
}

export const CANCELLATION_POLICY_SUMMARY: Record<
  string,
  { title: string; summary: string }
> = {
  FLEXIBLE: {
    title: "Flexibel annuleren",
    summary: "Gratis annuleren tot 24 uur voor aanvang; tot 6 uur vooraf 50% terugbetaling.",
  },
  MODERATE: {
    title: "Gemiddeld annuleringsbeleid",
    summary: "Gratis annuleren tot 48 uur voor aanvang; tot 24 uur vooraf 50% terugbetaling.",
  },
  STRICT: {
    title: "Strikt annuleringsbeleid",
    summary: "Gratis annuleren tot 7 dagen voor aanvang; tot 48 uur vooraf 50% terugbetaling.",
  },
  CUSTOM: {
    title: "Locatiespecifiek annuleringsbeleid",
    summary: "Bekijk de specifieke annuleringsvoorwaarden tijdens het afrekenen.",
  },
};

export type LocationSortOption =
  | "recommended"
  | "price_asc"
  | "price_desc"
  | "rating"
  | "distance";

export type SearchViewMode = "list" | "map";

export const DEFAULT_GEO_RADIUS_KM = 35;

export function formatDurationNl(durationMins: number): string {
  const hours = Math.floor(durationMins / 60);
  const mins = durationMins % 60;
  if (hours === 0) {
    return `${mins} min`;
  }
  if (mins === 0) {
    return `${hours} uur`;
  }
  if (mins === 30) {
    return `${hours},5 uur`;
  }
  return `${hours} uur ${mins} min`;
}

export function formatUnavailableReasonNl(reason: string): string {
  switch (reason) {
    case "CLOSED_ON_DATE":
      return "Deze suite is op deze datum gesloten. Kies een andere datum of suite.";
    case "CALENDAR_SYNC_UNHEALTHY":
      return "De live agenda van deze suite wordt momenteel bijgewerkt. Kies een andere suite of probeer het later opnieuw.";
    case "SUITE_INACTIVE":
      return "Deze suite is momenteel niet boekbaar. Kies een andere suite.";
    case "LOCATION_INACTIVE":
      return "Deze locatie is momenteel niet boekbaar.";
    default:
      return reason;
  }
}

export interface LocationSearchFilters {
  q?: string;
  city?: string;
  date?: string;
  durationMins?: number;
  guests?: number;
  minPriceCents?: number;
  maxPriceCents?: number;
  facilities?: string[];
  availableToday?: boolean;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  sort?: LocationSortOption;
}

export interface SearchExplorerInitialState {
  q: string;
  city: string;
  date: string;
  durationMins: string;
  guests: string;
  minPriceEur: string;
  maxPriceEur: string;
  facilities: string[];
  availableToday: boolean;
  lat: string;
  lng: string;
  radiusKm: string;
  sort: LocationSortOption;
}

export interface PublicLocationCard {
  id: string;
  slug: string;
  name: string;
  city: string;
  province: string | null;
  postcode: string;
  addressLine1: string;
  latitude: number | null;
  longitude: number | null;
  summary: string | null;
  coverImageUrl: string | null;
  facilities: string[];
  cancellationPolicyType: string;
  depositBps: number;
  featuredRank: number | null;
  ratingAvg: number;
  reviewCount: number;
  minPriceCents: number;
  minDurationMins: number;
  includedGuests: number;
  cleaningBufferMins: number;
  maxGuests: number;
  suiteCount: number;
  availableDate: string | null;
  availableSlotCount: number | null;
  earliestSlotTime: string | null;
  previewSlots: string[];
  distanceKm: number | null;
}

export interface PublicLocationDetail extends PublicLocationCard {
  description: string | null;
  directions: string | null;
  timezone: string;
  gallery: Array<{ url: string; alt: string }>;
  faqs: Array<{ question: string; answer: string }>;
  suites: Array<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    facilities: string[];
    coverImageUrl: string | null;
    minGuests: number;
    maxGuests: number;
    includedGuests: number;
    basePriceCents: number;
    extraGuestPriceCents: number;
    minDurationMins: number;
    maxDurationMins: number;
    maxAdvanceDays: number;
    cleaningBufferMins: number;
    durationOptions: Array<{
      durationMins: number;
      priceCents: number;
      includedGuests: number;
      extraGuestPriceCents: number;
    }>;
  }>;
  addonExtras: Array<{
    id: string;
    suiteId: string | null;
    name: string;
    description: string | null;
    priceCents: number;
    pricingUnit: "PER_BOOKING" | "PER_GUEST";
    category: string;
  }>;
  reviews: Array<{
    id: string;
    ratingOverall: number;
    ratingCleanliness: number;
    ratingPrivacy: number;
    ratingFacilities: number;
    ratingValue: number;
    comment: string;
    partnerReply: string | null;
    partnerRepliedAt: string | null;
    customerFirstName: string;
    suiteName: string;
    createdAt: string;
  }>;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Validates YYYY-MM-DD syntax AND actual calendar date existence
 * (rejects e.g. 2026-02-31 or 2026-13-01 before calling Luxon/DB date parsers).
 */
export function isValidLocalDateString(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function parseFacilityParam(
  raw: string | string[] | undefined | null,
): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    for (const part of item.split(",")) {
      const slug = part.trim().toLowerCase();
      if (slug && !seen.has(slug)) {
        seen.add(slug);
        result.push(slug);
      }
    }
  }
  return result;
}

/**
 * Generates normalized Dutch postcode lookup variants so "3511AA" matches "3511 AA" and vice versa.
 */
export function normalizeDutchPostcodeTerms(term: string): string[] {
  const trimmed = term.trim();
  const match = /^(\d{4})\s*([a-zA-Z]{1,2})$/.exec(trimmed);
  if (!match) return [];
  const digits = match[1]!;
  const letters = match[2]!.toUpperCase();
  const spaced = `${digits} ${letters}`;
  const compact = `${digits}${letters}`;
  return [...new Set([spaced, compact])];
}

/**
 * Formats a duration in minutes into idiomatic Dutch without raw JS decimals
 * or repeating fractions (e.g. 45 -> "45 min", 80 -> "1 uur 20 min",
 * 90 -> "1,5 uur", 120 -> "2 uur").
 */
export function formatDutchDuration(durationMins: number): string {
  if (!Number.isFinite(durationMins) || durationMins <= 0) return "";
  const totalMins = Math.round(durationMins);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} uur`;
  if (mins === 30) return `${hours},5 uur`;
  return `${hours} uur ${mins} min`;
}

export interface SearchableSuitePricingInput {
  minGuests: number;
  maxGuests: number;
  includedGuests: number;
  basePriceCents: number;
  extraGuestPriceCents: number;
  minDurationMins: number;
  maxDurationMins: number;
  durationOptions: ReadonlyArray<{
    durationMins: number;
    priceCents: number;
    includedGuests: number;
    extraGuestPriceCents: number;
  }>;
}

export interface SuitePriceMatchOptions {
  durationMins?: number;
  guests?: number;
  minPriceCents?: number;
  maxPriceCents?: number;
}

export interface SuitePriceMatch {
  priceCents: number;
  durationMins: number;
}

/**
 * Resolves the lowest effective all-in price (and corresponding duration) for a suite
 * that satisfies guest, duration, and price-range filters, matching `calculateSuiteQuote`
 * in `@privesauna/booking-engine`.
 *
 * When `durationMins` is omitted and `minPriceCents`/`maxPriceCents` are specified, all
 * active duration options (or valid fallback durations) are evaluated so a suite whose
 * shortest duration is below `minPriceCents` still matches if a longer duration falls
 * inside `[minPriceCents, maxPriceCents]`.
 */
export function resolveSuiteMatchingPricing(
  suite: SearchableSuitePricingInput,
  options: SuitePriceMatchOptions = {},
): SuitePriceMatch | null {
  const { durationMins, guests, minPriceCents, maxPriceCents } = options;

  if (
    minPriceCents !== undefined &&
    maxPriceCents !== undefined &&
    minPriceCents > maxPriceCents
  ) {
    return null;
  }

  if (guests !== undefined) {
    if (guests < suite.minGuests || guests > suite.maxGuests) {
      return null;
    }
  }

  const extraCharge = (included: number, extraPrice: number): number => {
    if (guests === undefined) return 0;
    return Math.max(0, guests - included) * extraPrice;
  };

  const inPriceRange = (price: number): boolean => {
    if (minPriceCents !== undefined && price < minPriceCents) return false;
    if (maxPriceCents !== undefined && price > maxPriceCents) return false;
    return true;
  };

  if (durationMins !== undefined) {
    let price: number;
    if (suite.durationOptions.length > 0) {
      const opt = suite.durationOptions.find((o) => o.durationMins === durationMins);
      if (!opt) return null;
      price = opt.priceCents + extraCharge(opt.includedGuests, opt.extraGuestPriceCents);
    } else {
      if (durationMins < suite.minDurationMins || durationMins > suite.maxDurationMins) {
        return null;
      }
      const scaledBase = roundHalfUp(
        (suite.basePriceCents * durationMins) / Math.max(1, suite.minDurationMins),
      );
      price = scaledBase + extraCharge(suite.includedGuests, suite.extraGuestPriceCents);
    }
    return inPriceRange(price) ? { priceCents: price, durationMins } : null;
  }

  const candidates: SuitePriceMatch[] = [];

  if (suite.durationOptions.length > 0) {
    for (const opt of suite.durationOptions) {
      const price = opt.priceCents + extraCharge(opt.includedGuests, opt.extraGuestPriceCents);
      if (inPriceRange(price)) {
        candidates.push({ priceCents: price, durationMins: opt.durationMins });
      }
    }
  } else {
    const minDur = Math.max(1, suite.minDurationMins);
    const maxDur = Math.max(minDur, suite.maxDurationMins);
    const stepDurations = new Set<number>([minDur, maxDur]);
    for (let d = minDur; d <= maxDur; d += 30) {
      stepDurations.add(d);
    }
    for (const d of [...stepDurations].sort((a, b) => a - b)) {
      const scaledBase =
        d === minDur
          ? suite.basePriceCents
          : roundHalfUp((suite.basePriceCents * d) / minDur);
      const price = scaledBase + extraCharge(suite.includedGuests, suite.extraGuestPriceCents);
      if (inPriceRange(price)) {
        candidates.push({ priceCents: price, durationMins: d });
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) =>
    a.priceCents !== b.priceCents
      ? a.priceCents - b.priceCents
      : a.durationMins - b.durationMins,
  );
  return candidates[0]!;
}

/**
 * Computes the effective all-in starting price for a suite under the given guest, duration,
 * and optional price-range filters, matching `calculateSuiteQuote` in `@privesauna/booking-engine`.
 * Returns `null` if the suite cannot satisfy the filters.
 */
export function computeSuiteEffectivePriceCents(
  suite: SearchableSuitePricingInput,
  options: SuitePriceMatchOptions = {},
): number | null {
  return resolveSuiteMatchingPricing(suite, options)?.priceCents ?? null;
}

/**
 * Resolves effective facilities for a suite:
 * - Facilities explicitly listed on any suite at the location are treated as suite-level
 *   differentiators (so filtering for `stoombad` won't falsely match a suite that lacks it).
 * - Location-level facilities not enumerated on any suite (e.g. `overnachting`, or locations
 *   whose suites have empty `facilities` arrays) apply to every suite at that location.
 */
export function resolveSuiteEffectiveFacilities(
  locationFacilities: readonly string[],
  allActiveSuites: ReadonlyArray<{ facilities: readonly string[] }>,
  suite: { facilities: readonly string[] },
): Set<string> {
  const allSuiteFacilities = new Set<string>();
  for (const s of allActiveSuites) {
    for (const f of s.facilities) {
      allSuiteFacilities.add(f);
    }
  }

  const effective = new Set<string>(suite.facilities);
  for (const f of locationFacilities) {
    if (!allSuiteFacilities.has(f)) {
      effective.add(f);
    }
  }
  return effective;
}

export function sortPublicLocationCards(
  cards: readonly PublicLocationCard[],
  sort: LocationSortOption = "recommended",
): PublicLocationCard[] {
  return [...cards].sort((a, b) => {
    if (sort === "price_asc") {
      if (a.minPriceCents !== b.minPriceCents) return a.minPriceCents - b.minPriceCents;
      return a.name.localeCompare(b.name, "nl");
    }
    if (sort === "price_desc") {
      if (b.minPriceCents !== a.minPriceCents) return b.minPriceCents - a.minPriceCents;
      return a.name.localeCompare(b.name, "nl");
    }
    if (sort === "rating") {
      if (b.ratingAvg !== a.ratingAvg) return b.ratingAvg - a.ratingAvg;
      if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
      return a.minPriceCents - b.minPriceCents;
    }
    if (sort === "distance") {
      const distA = a.distanceKm ?? Number.POSITIVE_INFINITY;
      const distB = b.distanceKm ?? Number.POSITIVE_INFINITY;
      if (distA !== distB) return distA - distB;
      const rankA = a.featuredRank ?? 9999;
      const rankB = b.featuredRank ?? 9999;
      if (rankA !== rankB) return rankA - rankB;
      return a.minPriceCents - b.minPriceCents;
    }
    const rankA = a.featuredRank ?? 9999;
    const rankB = b.featuredRank ?? 9999;
    if (rankA !== rankB) return rankA - rankB;
    if (a.minPriceCents !== b.minPriceCents) return a.minPriceCents - b.minPriceCents;
    return a.name.localeCompare(b.name, "nl");
  });
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseOptionalBoundedInt(
  raw: string,
  min: number,
  max: number,
): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) return undefined;
  return num;
}

function parseOptionalBoundedFloat(
  raw: string,
  min: number,
  max: number,
): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return undefined;
  return num;
}

export function parseSearchPageParams(
  sp: Record<string, string | string[] | undefined>,
): {
  filters: LocationSearchFilters;
  initialState: SearchExplorerInitialState;
  initialViewMode: SearchViewMode;
} {
  const q = firstParam(sp.q).trim();
  const city = firstParam(sp.city).trim();
  const rawDate = firstParam(sp.date).trim();
  const validDate = isValidLocalDateString(rawDate) ? rawDate : "";
  const durationNum = parseOptionalBoundedInt(firstParam(sp.duration_mins).trim(), 30, 1440);
  const guestsNum = parseOptionalBoundedInt(firstParam(sp.guests).trim(), 1, 24);
  let minPriceCentsNum = parseOptionalBoundedInt(
    firstParam(sp.min_price_cents).trim(),
    0,
    10_000_000,
  );
  let maxPriceCentsNum = parseOptionalBoundedInt(
    firstParam(sp.max_price_cents).trim(),
    0,
    10_000_000,
  );
  if (
    minPriceCentsNum !== undefined &&
    maxPriceCentsNum !== undefined &&
    minPriceCentsNum > maxPriceCentsNum
  ) {
    [minPriceCentsNum, maxPriceCentsNum] = [maxPriceCentsNum, minPriceCentsNum];
  }
  const facilities = parseFacilityParam(sp.facilities);
  const availableToday = firstParam(sp.available_today) === "true";

  const latNum = parseOptionalBoundedFloat(firstParam(sp.lat).trim(), -90, 90);
  const lngNum = parseOptionalBoundedFloat(firstParam(sp.lng).trim(), -180, 180);
  const hasGeo = latNum !== undefined && lngNum !== undefined;
  const radiusKmNum = hasGeo
    ? (parseOptionalBoundedFloat(firstParam(sp.radius_km).trim(), 1, 250) ?? DEFAULT_GEO_RADIUS_KM)
    : undefined;

  const sortRaw = firstParam(sp.sort);
  const sort: LocationSortOption =
    sortRaw === "price_asc" ||
    sortRaw === "price_desc" ||
    sortRaw === "rating" ||
    sortRaw === "distance"
      ? sortRaw
      : "recommended";

  const initialViewMode: SearchViewMode = firstParam(sp.view) === "map" ? "map" : "list";

  const filters: LocationSearchFilters = {
    ...(q ? { q } : {}),
    ...(city ? { city } : {}),
    ...(!availableToday && validDate ? { date: validDate } : {}),
    ...(durationNum !== undefined ? { durationMins: durationNum } : {}),
    ...(guestsNum !== undefined ? { guests: guestsNum } : {}),
    ...(minPriceCentsNum !== undefined ? { minPriceCents: minPriceCentsNum } : {}),
    ...(maxPriceCentsNum !== undefined ? { maxPriceCents: maxPriceCentsNum } : {}),
    ...(facilities.length > 0 ? { facilities } : {}),
    ...(availableToday ? { availableToday: true } : {}),
    ...(hasGeo ? { lat: latNum, lng: lngNum, radiusKm: radiusKmNum } : {}),
    sort,
  };

  const initialState: SearchExplorerInitialState = {
    q: q || city,
    city,
    date: availableToday ? "" : validDate,
    durationMins: durationNum !== undefined ? String(durationNum) : "",
    guests: guestsNum !== undefined ? String(guestsNum) : "",
    minPriceEur:
      minPriceCentsNum !== undefined ? String(Math.round(minPriceCentsNum / 100)) : "",
    maxPriceEur:
      maxPriceCentsNum !== undefined ? String(Math.round(maxPriceCentsNum / 100)) : "",
    facilities,
    availableToday,
    lat: hasGeo ? String(latNum) : "",
    lng: hasGeo ? String(lngNum) : "",
    radiusKm: hasGeo && radiusKmNum !== undefined ? String(radiusKmNum) : "",
    sort,
  };

  return { filters, initialState, initialViewMode };
}

export function buildSearchQueryParams(
  state: SearchExplorerInitialState,
  options: { includeView?: boolean; viewMode?: SearchViewMode } = {},
): URLSearchParams {
  const params = new URLSearchParams();
  const trimmedQ = state.q.trim();
  const trimmedCity = state.city.trim();

  if (trimmedCity) {
    params.set("city", trimmedCity);
    if (trimmedQ && trimmedQ.toLowerCase() !== trimmedCity.toLowerCase()) {
      params.set("q", trimmedQ);
    }
  } else if (trimmedQ) {
    params.set("q", trimmedQ);
  }

  if (state.availableToday) {
    params.set("available_today", "true");
  } else if (state.date && isValidLocalDateString(state.date)) {
    params.set("date", state.date);
  }

  if (state.durationMins) params.set("duration_mins", state.durationMins);
  if (state.guests) params.set("guests", state.guests);

  let parsedMinCents: number | undefined;
  let parsedMaxCents: number | undefined;

  if (state.minPriceEur.trim() !== "") {
    const cents = Math.round(Number(state.minPriceEur) * 100);
    if (Number.isFinite(cents) && cents >= 0) {
      parsedMinCents = cents;
    }
  }
  if (state.maxPriceEur.trim() !== "") {
    const cents = Math.round(Number(state.maxPriceEur) * 100);
    if (Number.isFinite(cents) && cents >= 0) {
      parsedMaxCents = cents;
    }
  }
  if (
    parsedMinCents !== undefined &&
    parsedMaxCents !== undefined &&
    parsedMinCents > parsedMaxCents
  ) {
    [parsedMinCents, parsedMaxCents] = [parsedMaxCents, parsedMinCents];
  }
  if (parsedMinCents !== undefined) {
    params.set("min_price_cents", String(parsedMinCents));
  }
  if (parsedMaxCents !== undefined) {
    params.set("max_price_cents", String(parsedMaxCents));
  }

  if (state.facilities.length > 0) {
    params.set("facilities", state.facilities.join(","));
  }

  if (state.lat.trim() && state.lng.trim()) {
    const lat = Number(state.lat);
    const lng = Number(state.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      params.set("lat", String(lat));
      params.set("lng", String(lng));
      const radius = Number(state.radiusKm);
      if (Number.isFinite(radius) && radius >= 1 && radius <= 250) {
        params.set("radius_km", String(radius));
      }
    }
  }

  if (state.sort && state.sort !== "recommended") {
    params.set("sort", state.sort);
  }

  if (options.includeView && options.viewMode === "map") {
    params.set("view", "map");
  }

  return params;
}

export function buildVenueDetailHref(
  slug: string,
  options: {
    effectiveDate?: string | null;
    guests?: string | number;
    durationMins?: string | number;
  } = {},
): string {
  const params = new URLSearchParams();
  if (options.effectiveDate && isValidLocalDateString(options.effectiveDate)) {
    params.set("date", options.effectiveDate);
  }
  const guestsStr =
    options.guests !== undefined && options.guests !== "" ? String(options.guests) : "";
  if (guestsStr) {
    params.set("guests", guestsStr);
  }
  const durationStr =
    options.durationMins !== undefined && options.durationMins !== ""
      ? String(options.durationMins)
      : "";
  if (durationStr) {
    params.set("duration_mins", durationStr);
  }
  const qs = params.toString();
  return qs ? `/sauna/${slug}?${qs}` : `/sauna/${slug}`;
}

// =============================================================================
// Netherlands Map Projection & Pin Decluttering
// =============================================================================

export const NL_MAP_VIEWBOX = {
  width: 400,
  height: 460,
  padX: 30,
  padY: 30,
} as const;

export const NL_BOUNDS = {
  minLat: 50.7,
  maxLat: 53.6,
  minLng: 3.3,
  maxLng: 7.25,
} as const;

export function projectToNlMap(lat: number, lng: number): { x: number; y: number } {
  const innerW = NL_MAP_VIEWBOX.width - NL_MAP_VIEWBOX.padX * 2;
  const innerH = NL_MAP_VIEWBOX.height - NL_MAP_VIEWBOX.padY * 2;
  const rawX =
    ((lng - NL_BOUNDS.minLng) / (NL_BOUNDS.maxLng - NL_BOUNDS.minLng)) * innerW +
    NL_MAP_VIEWBOX.padX;
  const rawY =
    ((NL_BOUNDS.maxLat - lat) / (NL_BOUNDS.maxLat - NL_BOUNDS.minLat)) * innerH +
    NL_MAP_VIEWBOX.padY;
  return {
    x: Math.min(NL_MAP_VIEWBOX.width - 16, Math.max(16, Math.round(rawX * 10) / 10)),
    y: Math.min(NL_MAP_VIEWBOX.height - 16, Math.max(16, Math.round(rawY * 10) / 10)),
  };
}

// Simplified Netherlands border coordinates projected through `projectToNlMap`
// so the silhouette aligns geographically with venue pins.
const NL_BORDER_LAT_LNG: ReadonlyArray<readonly [number, number]> = [
  [52.96, 4.76], // Den Helder
  [53.26, 5.42], // Harlingen / Friesland coast
  [53.44, 6.22], // Lauwersoog
  [53.33, 6.92], // Delfzijl
  [52.98, 7.21], // Bad Nieuweschans / Oost-Groningen
  [52.64, 7.06], // Emmen
  [52.22, 6.95], // Enschede
  [51.96, 6.72], // Winterswijk
  [51.84, 5.96], // Nijmegen
  [51.37, 6.17], // Venlo
  [50.85, 6.02], // Kerkrade
  [50.77, 5.71], // Maastricht
  [51.24, 5.65], // Weert
  [51.45, 4.95], // Tilburg / Baarle
  [51.38, 4.35], // Bergen op Zoom
  [51.35, 3.38], // Cadzand / Zeeuws-Vlaanderen
  [51.57, 3.55], // Walcheren
  [51.83, 3.88], // Goeree
  [51.98, 4.12], // Hoek van Holland
  [52.24, 4.44], // Noordwijk
  [52.47, 4.56], // IJmuiden
];

export const NL_MAP_OUTLINE_PATH: string = (() => {
  const points = NL_BORDER_LAT_LNG.map(([lat, lng]) => projectToNlMap(lat, lng));
  return (
    points
      .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(" ") + " Z"
  );
})();

export interface MapPinLayout {
  location: PublicLocationCard;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  pillWidth: number;
  pillHeight: number;
  priceLabel: string;
  wasOffset: boolean;
}

const PIN_PILL_HEIGHT = 28;
const PIN_LABEL_EXTRA_BOTTOM = 18; // space for city name below pill
const PIN_MARGIN_X = 8;
const PIN_MARGIN_TOP = 20;
const PIN_MARGIN_BOTTOM = 36;

interface PinRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function pinRectAt(x: number, y: number, pillWidth: number): PinRect {
  const halfW = pillWidth / 2;
  return {
    left: x - halfW - 3,
    right: x + halfW + 3,
    top: y - PIN_PILL_HEIGHT / 2 - 2,
    bottom: y + PIN_PILL_HEIGHT / 2 + PIN_LABEL_EXTRA_BOTTOM,
  };
}

function rectsOverlap(a: PinRect, b: PinRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function clampPinCenter(
  x: number,
  y: number,
  pillWidth: number,
): { x: number; y: number } {
  const halfW = pillWidth / 2;
  return {
    x: Math.min(
      NL_MAP_VIEWBOX.width - halfW - PIN_MARGIN_X,
      Math.max(halfW + PIN_MARGIN_X, Math.round(x * 10) / 10),
    ),
    y: Math.min(
      NL_MAP_VIEWBOX.height - PIN_MARGIN_BOTTOM,
      Math.max(PIN_MARGIN_TOP, Math.round(y * 10) / 10),
    ),
  };
}

/**
 * Projects coordinate-bearing locations onto the Netherlands SVG map, sizes price pills
 * dynamically, clamps inside the viewBox, and deterministically declutters overlapping pins
 * (such as Amsterdam / Utrecht / Rotterdam or multiple venues in the same city).
 */
export function layoutMapPins(
  locations: readonly PublicLocationCard[],
  formatPrice: (cents: number) => string,
): MapPinLayout[] {
  const placed: Array<{ layout: MapPinLayout; rect: PinRect }> = [];

  for (const loc of locations) {
    if (
      loc.latitude === null ||
      loc.longitude === null ||
      !Number.isFinite(loc.latitude) ||
      !Number.isFinite(loc.longitude)
    ) {
      continue;
    }

    const priceLabel = formatPrice(loc.minPriceCents);
    const pillWidth = Math.max(74, Math.ceil(priceLabel.length * 7.2 + 20));
    const anchor = projectToNlMap(loc.latitude, loc.longitude);
    const clampedAnchor = clampPinCenter(anchor.x, anchor.y, pillWidth);

    let chosenX = clampedAnchor.x;
    let chosenY = clampedAnchor.y;
    let chosenRect = pinRectAt(chosenX, chosenY, pillWidth);

    const hasCollision = (rect: PinRect) => placed.some((p) => rectsOverlap(rect, p.rect));

    if (hasCollision(chosenRect)) {
      let found = false;
      // Search outward in clean rings (cardinal + diagonal directions) to find the closest open spot
      const angles = [
        -Math.PI / 2, // up
        Math.PI / 2, // down
        Math.PI, // left
        0, // right
        -Math.PI / 4,
        (-3 * Math.PI) / 4,
        Math.PI / 4,
        (3 * Math.PI) / 4,
      ];
      for (let radius = 24; radius <= 140 && !found; radius += 14) {
        for (const angle of angles) {
          const cand = clampPinCenter(
            clampedAnchor.x + Math.cos(angle) * radius * 1.15,
            clampedAnchor.y + Math.sin(angle) * radius,
            pillWidth,
          );
          const candRect = pinRectAt(cand.x, cand.y, pillWidth);
          if (!hasCollision(candRect)) {
            chosenX = cand.x;
            chosenY = cand.y;
            chosenRect = candRect;
            found = true;
            break;
          }
        }
      }
    }

    const dx = chosenX - anchor.x;
    const dy = chosenY - anchor.y;
    const wasOffset = Math.hypot(dx, dy) > 8;

    placed.push({
      layout: {
        location: loc,
        anchorX: anchor.x,
        anchorY: anchor.y,
        x: chosenX,
        y: chosenY,
        pillWidth,
        pillHeight: PIN_PILL_HEIGHT,
        priceLabel,
        wasOffset,
      },
      rect: chosenRect,
    });
  }

  return placed.map((p) => p.layout);
}
