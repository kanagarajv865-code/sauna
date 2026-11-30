import { isSafeMediaImageUrl } from "@privesauna/shared/media-url";
import type { PublicLocationDetail } from "./storefront-shared";

export type VenueVisualVariant = "sanctuary" | "timber" | "thermal" | "courtyard";

export const MAX_GALLERY_SLIDES = 24;

export interface GallerySlide {
  id: string;
  imageUrl: string | null;
  alt: string;
  caption: string;
  eyebrow: string;
  slugSeed: string;
  variant: VenueVisualVariant;
}

export interface SlotItem {
  startUtc: string;
  endUtc: string;
  startLocalTime: string;
  endLocalTime: string;
  durationMins: number;
}

export interface SlotGroup {
  key: "morning" | "afternoon" | "evening";
  label: string;
  slots: SlotItem[];
}

export interface ReviewCategoryAverages {
  cleanliness: number;
  privacy: number;
  facilities: number;
  value: number;
}

export interface QuickDateOption {
  isoDate: string;
  label: string;
  sublabel: string;
}

export interface GallerySlideLabels {
  coverEyebrow: string;
  coverAlt: (location: string, city: string) => string;
  impressionEyebrow: string;
  impressionAlt: (location: string, index: number) => string;
  impressionCaption: (location: string) => string;
  suiteEyebrow: string;
  suiteCaption: (suite: string, min: number, max: number) => string;
  frames: Record<VenueVisualVariant, { eyebrow: string; caption: string }>;
}

const DEFAULT_NL_GALLERY_SLIDE_LABELS: GallerySlideLabels = {
  coverEyebrow: "Hoofdimpressie",
  coverAlt: (location, city) => `${location} in ${city} — privé sauna`,
  impressionEyebrow: "Impressie",
  impressionAlt: (location, index) => `${location} impressie ${index}`,
  impressionCaption: (location) => `${location} — detailweergave`,
  suiteEyebrow: "Privé suite",
  suiteCaption: (suite, min, max) => `${suite} (${min}–${max} gasten)`,
  frames: {
    sanctuary: {
      eyebrow: "Architectuur",
      caption: "Volledig besloten wellness-architectuur met gedempt daglicht",
    },
    timber: {
      eyebrow: "Finse warmte",
      caption: "Natuurlijk cederhout en droge saunawarmte op privé-niveau",
    },
    thermal: {
      eyebrow: "Water & rust",
      caption: "Verwarmd bad en verstilde overgang tussen warm en koud",
    },
    courtyard: {
      eyebrow: "Privacy & ritueel",
      caption: "Ongestoord ontspannen met gegarandeerde schoonmaaktijd tussen sessies",
    },
  },
};

export type LightboxKeyAction =
  | { type: "goto"; index: number }
  | { type: "close" }
  | { type: "noop" };

export function resolveGalleryLightboxKey(
  key: string,
  index: number,
  total: number,
): LightboxKeyAction {
  if (total <= 0) return { type: "noop" };
  switch (key) {
    case "Escape":
      return { type: "close" };
    case "ArrowLeft":
      return { type: "goto", index: (index - 1 + total) % total };
    case "ArrowRight":
      return { type: "goto", index: (index + 1) % total };
    case "Home":
      return { type: "goto", index: 0 };
    case "End":
      return { type: "goto", index: total - 1 };
    default:
      return { type: "noop" };
  }
}

const FALLBACK_VARIANTS: readonly VenueVisualVariant[] = [
  "sanctuary",
  "timber",
  "thermal",
  "courtyard",
];

function cleanAltText(raw: string | null | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed.slice(0, 180) : fallback;
}

export function buildGallerySlides(
  location: PublicLocationDetail,
  labels: GallerySlideLabels = DEFAULT_NL_GALLERY_SLIDE_LABELS,
): GallerySlide[] {
  const slides: GallerySlide[] = [];
  const seenUrls = new Set<string>();

  const tryAddUrl = (rawUrl: string | null | undefined): string | null => {
    const trimmed = rawUrl?.trim() ?? "";
    if (!trimmed || seenUrls.has(trimmed) || !isSafeMediaImageUrl(trimmed)) {
      return null;
    }
    if (slides.length >= MAX_GALLERY_SLIDES) {
      return null;
    }
    seenUrls.add(trimmed);
    return trimmed;
  };

  const coverUrl = tryAddUrl(location.coverImageUrl);
  if (coverUrl) {
    slides.push({
      id: "cover",
      imageUrl: coverUrl,
      alt: labels.coverAlt(location.name, location.city),
      caption: `${location.name} · ${location.city}`,
      eyebrow: labels.coverEyebrow,
      slugSeed: `${location.slug}-cover`,
      variant: "sanctuary",
    });
  }

  for (let i = 0; i < location.gallery.length; i++) {
    const item = location.gallery[i]!;
    const safeUrl = tryAddUrl(item.url);
    if (!safeUrl) continue;
    const alt = cleanAltText(item.alt, labels.impressionAlt(location.name, slides.length + 1));
    slides.push({
      id: `gallery-${i}`,
      imageUrl: safeUrl,
      alt,
      caption: item.alt?.trim() ? alt : labels.impressionCaption(location.name),
      eyebrow: labels.impressionEyebrow,
      slugSeed: `${location.slug}-g-${i}`,
      variant: FALLBACK_VARIANTS[i % FALLBACK_VARIANTS.length]!,
    });
  }

  for (let i = 0; i < location.suites.length; i++) {
    const suite = location.suites[i]!;
    const safeUrl = tryAddUrl(suite.coverImageUrl);
    if (!safeUrl) continue;
    slides.push({
      id: `suite-photo-${suite.id}`,
      imageUrl: safeUrl,
      alt: `${suite.name} — ${location.name}`,
      caption: labels.suiteCaption(suite.name, suite.minGuests, suite.maxGuests),
      eyebrow: labels.suiteEyebrow,
      slugSeed: `${location.slug}-${suite.slug}`,
      variant: FALLBACK_VARIANTS[(i + 1) % FALLBACK_VARIANTS.length]!,
    });
  }

  // Ensure a cohesive 5-frame quiet-luxury editorial grid with zero blank gaps for 0–4 photos.
  let frameIdx = 0;
  while (slides.length < 5) {
    const suiteRef = location.suites[frameIdx % Math.max(1, location.suites.length)];
    const variant = FALLBACK_VARIANTS[frameIdx % FALLBACK_VARIANTS.length]!;
    const spec = labels.frames[variant];
    const isHero = slides.length === 0;
    slides.push({
      id: `architectural-${frameIdx}`,
      imageUrl: null,
      alt: isHero
        ? labels.coverAlt(location.name, location.city)
        : suiteRef
          ? `${suiteRef.name} — ${spec.eyebrow}`
          : `${location.name} — ${spec.eyebrow}`,
      caption: isHero
        ? `${location.name} · ${location.city}`
        : suiteRef && frameIdx > 0 && frameIdx <= location.suites.length
          ? labels.suiteCaption(suiteRef.name, suiteRef.minGuests, suiteRef.maxGuests)
          : spec.caption,
      eyebrow: isHero ? location.city : spec.eyebrow,
      slugSeed: `${location.slug}-frame-${frameIdx}`,
      variant,
    });
    frameIdx++;
  }

  return slides;
}

export function groupSlotsByDaypart(slots: SlotItem[]): SlotGroup[] {
  const morning: SlotItem[] = [];
  const afternoon: SlotItem[] = [];
  const evening: SlotItem[] = [];

  for (const slot of slots) {
    const hour = Number.parseInt(slot.startLocalTime.slice(0, 2), 10);
    if (!Number.isNaN(hour) && hour < 12) {
      morning.push(slot);
    } else if (!Number.isNaN(hour) && hour < 17) {
      afternoon.push(slot);
    } else {
      evening.push(slot);
    }
  }

  const groups: SlotGroup[] = [];
  if (morning.length > 0) {
    groups.push({ key: "morning", label: "Ochtend", slots: morning });
  }
  if (afternoon.length > 0) {
    groups.push({ key: "afternoon", label: "Middag", slots: afternoon });
  }
  if (evening.length > 0) {
    groups.push({ key: "evening", label: "Avond", slots: evening });
  }
  return groups;
}

export function computeReviewCategoryAverages(
  reviews: PublicLocationDetail["reviews"],
): ReviewCategoryAverages | null {
  if (reviews.length === 0) return null;
  const count = reviews.length;
  const totals = reviews.reduce(
    (acc, r) => ({
      cleanliness: acc.cleanliness + r.ratingCleanliness,
      privacy: acc.privacy + r.ratingPrivacy,
      facilities: acc.facilities + r.ratingFacilities,
      value: acc.value + r.ratingValue,
    }),
    { cleanliness: 0, privacy: 0, facilities: 0, value: 0 },
  );

  const round1 = (n: number) => Math.round((n / count) * 10) / 10;
  return {
    cleanliness: round1(totals.cleanliness),
    privacy: round1(totals.privacy),
    facilities: round1(totals.facilities),
    value: round1(totals.value),
  };
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map((v) => Number.parseInt(v, 10));
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const NL_WEEKDAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"] as const;
const NL_MONTHS = [
  "jan",
  "feb",
  "mrt",
  "apr",
  "mei",
  "jun",
  "jul",
  "aug",
  "sep",
  "okt",
  "nov",
  "dec",
] as const;

export function formatShortDutchDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map((v) => Number.parseInt(v, 10));
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = NL_WEEKDAYS[dt.getUTCDay()];
  const mon = NL_MONTHS[dt.getUTCMonth()];
  return `${wd} ${d} ${mon}`;
}

export function buildQuickDateOptions(minDateIso: string): QuickDateOption[] {
  const offsets = [
    { days: 0, label: "Vandaag" },
    { days: 1, label: "Morgen" },
    { days: 2, label: "Overmorgen" },
  ];
  return offsets.map(({ days, label }) => {
    const isoDate = addDaysIso(minDateIso, days);
    return {
      isoDate,
      label,
      sublabel: formatShortDutchDate(isoDate),
    };
  });
}

export function formatDurationHoursLabel(durationMins: number): string {
  const hours = durationMins / 60;
  if (Number.isInteger(hours)) {
    return `${hours} uur`;
  }
  return `${hours.toFixed(1).replace(".", ",")} uur`;
}

export function formatReviewDateDutch(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return "";
  return `${parsed.getUTCDate()} ${NL_MONTHS[parsed.getUTCMonth()]} ${parsed.getUTCFullYear()}`;
}

export type SuiteSelectionCandidate = Pick<
  PublicLocationDetail["suites"][number],
  "id" | "minGuests" | "maxGuests" | "minDurationMins" | "durationOptions"
>;

export function resolveInitialSuiteSelection<T extends SuiteSelectionCandidate>(
  suites: readonly T[],
  prefs: { defaultGuests?: number; defaultDurationMins?: number },
): T | null {
  if (suites.length === 0) return null;

  const matchesGuests = (suite: T) =>
    prefs.defaultGuests === undefined ||
    (prefs.defaultGuests >= suite.minGuests && prefs.defaultGuests <= suite.maxGuests);

  const matchesDuration = (suite: T) =>
    prefs.defaultDurationMins === undefined ||
    suite.durationOptions.some((o) => o.durationMins === prefs.defaultDurationMins);

  if (prefs.defaultGuests !== undefined && prefs.defaultDurationMins !== undefined) {
    const exact = suites.find((s) => matchesGuests(s) && matchesDuration(s));
    if (exact) return exact;
  }

  if (prefs.defaultGuests !== undefined) {
    const byGuests = suites.find(matchesGuests);
    if (byGuests) return byGuests;
  }

  if (prefs.defaultDurationMins !== undefined) {
    const byDuration = suites.find(matchesDuration);
    if (byDuration) return byDuration;
  }

  return suites[0] ?? null;
}

export function clampGuestsForSuite(
  suite: Pick<SuiteSelectionCandidate, "minGuests" | "maxGuests"> | null,
  defaultGuests?: number,
): number {
  const desired = defaultGuests ?? 2;
  if (!suite) return desired;
  return Math.min(suite.maxGuests, Math.max(suite.minGuests, desired));
}

export function resolveDurationForSuite(
  suite: Pick<SuiteSelectionCandidate, "minDurationMins" | "durationOptions"> | null,
  defaultDurationMins?: number,
): number {
  if (!suite) return defaultDurationMins ?? 120;
  if (
    defaultDurationMins !== undefined &&
    suite.durationOptions.some((o) => o.durationMins === defaultDurationMins)
  ) {
    return defaultDurationMins;
  }
  return suite.durationOptions[0]?.durationMins ?? suite.minDurationMins ?? 120;
}
