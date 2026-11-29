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
  sort?: "recommended" | "price_asc" | "price_desc" | "rating";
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
