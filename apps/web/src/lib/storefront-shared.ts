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

export function getFacilityLabel(slug: string): string {
  return FACILITY_LABELS.get(slug) ?? slug;
}

export const CANCELLATION_POLICY_SUMMARY: Record<
  string,
  { title: string; summary: string }
> = {
  FLEXIBLE: {
    title: "Flexibel annuleren",
    summary: "Gratis annuleren tot 48 uur voor aanvang; tot 24 uur vooraf 50% terugbetaling.",
  },
  MODERATE: {
    title: "Gemiddeld annuleringsbeleid",
    summary: "Gratis annuleren tot 72 uur voor aanvang; tot 24 uur vooraf 50% terugbetaling.",
  },
  STRICT: {
    title: "Strikt annuleringsbeleid",
    summary: "Gratis annuleren tot 7 dagen voor aanvang; daarna geen restitutie.",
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
  maxGuests: number;
  suiteCount: number;
  availableDate: string | null;
  availableSlotCount: number | null;
  earliestSlotTime: string | null;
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
