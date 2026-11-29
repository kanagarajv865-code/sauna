import type { PublicLocationDetail } from "./storefront-shared";

export type VenueVisualVariant = "sanctuary" | "timber" | "thermal" | "courtyard";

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

const FALLBACK_ARCHITECTURAL_FRAMES: ReadonlyArray<{
  variant: VenueVisualVariant;
  eyebrow: string;
  caption: string;
}> = [
  {
    variant: "sanctuary",
    eyebrow: "Architectuur",
    caption: "Volledig besloten wellness-architectuur met gedempt daglicht",
  },
  {
    variant: "timber",
    eyebrow: "Finse warmte",
    caption: "Natuurlijk cederhout en droge saunawarmte op privé-niveau",
  },
  {
    variant: "thermal",
    eyebrow: "Water & rust",
    caption: "Verwarmd bad en verstilde overgang tussen warm en koud",
  },
  {
    variant: "courtyard",
    eyebrow: "Privacy & ritueel",
    caption: "Ongestoord ontspannen met gegarandeerde schoonmaaktijd tussen sessies",
  },
];

export function buildGallerySlides(location: PublicLocationDetail): GallerySlide[] {
  const slides: GallerySlide[] = [];
  const seenUrls = new Set<string>();

  if (location.coverImageUrl) {
    seenUrls.add(location.coverImageUrl);
    slides.push({
      id: "cover",
      imageUrl: location.coverImageUrl,
      alt: `${location.name} — hoofdfoto`,
      caption: `${location.name} in ${location.city}`,
      eyebrow: "Hoofdimpressie",
      slugSeed: `${location.slug}-cover`,
      variant: "sanctuary",
    });
  }

  for (let i = 0; i < location.gallery.length; i++) {
    const item = location.gallery[i]!;
    if (!item.url || seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    slides.push({
      id: `gallery-${i}`,
      imageUrl: item.url,
      alt: item.alt || `${location.name} impressie ${i + 1}`,
      caption: item.alt || `${location.name} — detailweergave`,
      eyebrow: "Impressie",
      slugSeed: `${location.slug}-g-${i}`,
      variant: FALLBACK_ARCHITECTURAL_FRAMES[i % FALLBACK_ARCHITECTURAL_FRAMES.length]!.variant,
    });
  }

  for (let i = 0; i < location.suites.length; i++) {
    const suite = location.suites[i]!;
    if (suite.coverImageUrl && !seenUrls.has(suite.coverImageUrl)) {
      seenUrls.add(suite.coverImageUrl);
      slides.push({
        id: `suite-photo-${suite.id}`,
        imageUrl: suite.coverImageUrl,
        alt: `${suite.name} — ${location.name}`,
        caption: `${suite.name} (${suite.minGuests}–${suite.maxGuests} gasten)`,
        eyebrow: "Privé suite",
        slugSeed: `${location.slug}-${suite.slug}`,
        variant: FALLBACK_ARCHITECTURAL_FRAMES[(i + 1) % FALLBACK_ARCHITECTURAL_FRAMES.length]!.variant,
      });
    }
  }

  // Ensure a cohesive 5-frame quiet-luxury editorial grid even when a partner hasn't uploaded photos yet.
  let frameIdx = 0;
  while (slides.length < 5) {
    const suiteRef = location.suites[frameIdx % Math.max(1, location.suites.length)];
    const spec =
      FALLBACK_ARCHITECTURAL_FRAMES[frameIdx % FALLBACK_ARCHITECTURAL_FRAMES.length]!;
    const isHero = slides.length === 0;
    slides.push({
      id: `architectural-${frameIdx}`,
      imageUrl: null,
      alt: isHero
        ? `${location.name} in ${location.city}`
        : suiteRef
          ? `${suiteRef.name} — ${spec.eyebrow}`
          : `${location.name} — ${spec.eyebrow}`,
      caption: isHero
        ? `${location.name} · ${location.city}`
        : suiteRef && frameIdx > 0 && frameIdx <= location.suites.length
          ? `${suiteRef.name} · ${suiteRef.minGuests}–${suiteRef.maxGuests} gasten`
          : spec.caption,
      eyebrow: isHero ? location.city : spec.eyebrow,
      slugSeed: `${location.slug}-frame-${frameIdx}`,
      variant: spec.variant,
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
