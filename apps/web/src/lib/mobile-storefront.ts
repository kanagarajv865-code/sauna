import { isSafeMediaImageUrl } from "@privesauna/shared";
import { getFacilityLabel, type PublicLocationDetail } from "./storefront-shared";

export interface GallerySlide {
  id: string;
  visualSlug: string;
  imageUrl: string | null;
  alt: string;
  caption: string;
  tag: string;
}

/**
 * Builds a deterministic, DEMO_MODE-safe gallery slide list for a sauna location.
 * Combines the location cover photo, validated gallery photos, and each suite's
 * photo/architectural artwork so mobile swipe carousels and desktop mosaics
 * always render a rich quiet-luxury visual experience even without uploaded media.
 */
export function buildVenueGallerySlides(
  location: Pick<
    PublicLocationDetail,
    "slug" | "name" | "city" | "coverImageUrl" | "gallery" | "suites"
  >,
): GallerySlide[] {
  const slides: GallerySlide[] = [];
  const seenUrls = new Set<string>();

  const coverUrl =
    location.coverImageUrl && isSafeMediaImageUrl(location.coverImageUrl)
      ? location.coverImageUrl
      : null;

  if (coverUrl) {
    seenUrls.add(coverUrl);
  }

  slides.push({
    id: `cover-${location.slug}`,
    visualSlug: location.slug,
    imageUrl: coverUrl,
    alt: `${location.name} in ${location.city}`,
    caption: location.name,
    tag: location.city,
  });

  for (let i = 0; i < location.gallery.length; i += 1) {
    const item = location.gallery[i];
    if (!item?.url || !isSafeMediaImageUrl(item.url) || seenUrls.has(item.url)) {
      continue;
    }
    seenUrls.add(item.url);
    const label = item.alt?.trim() || `${location.name} — sfeerimpressie ${i + 1}`;
    slides.push({
      id: `gallery-${i}-${location.slug}`,
      visualSlug: `${location.slug}-g${i}`,
      imageUrl: item.url,
      alt: label,
      caption: label,
      tag: "Impressie",
    });
  }

  for (const suite of location.suites) {
    const suiteUrl =
      suite.coverImageUrl && isSafeMediaImageUrl(suite.coverImageUrl)
        ? suite.coverImageUrl
        : null;

    if (suiteUrl && seenUrls.has(suiteUrl)) {
      continue;
    }
    if (suiteUrl) {
      seenUrls.add(suiteUrl);
    }

    const facilityPreview = suite.facilities
      .slice(0, 2)
      .map((fac) => getFacilityLabel(fac))
      .join(" · ");

    slides.push({
      id: `suite-${suite.id}`,
      visualSlug: `${location.slug}-${suite.slug}`,
      imageUrl: suiteUrl,
      alt: `${suite.name} bij ${location.name}`,
      caption: facilityPreview ? `${suite.name} — ${facilityPreview}` : suite.name,
      tag: "Privé suite",
    });
  }

  return slides;
}

export interface SearchFilterSummaryInput {
  q: string;
  city: string;
  date: string;
  durationMins: string;
  guests: string;
  maxPriceEur: string;
  facilities: string[];
  availableToday: boolean;
}

export interface ActiveFilterChip {
  key: string;
  label: string;
  kind:
    | "q"
    | "date"
    | "availableToday"
    | "guests"
    | "durationMins"
    | "maxPriceEur"
    | "facility";
  value?: string;
}

export function buildActiveFilterChips(filters: SearchFilterSummaryInput): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  const locationQuery = filters.q.trim() || filters.city.trim();
  if (locationQuery) {
    chips.push({ key: "q", label: locationQuery, kind: "q" });
  }
  if (filters.availableToday) {
    chips.push({ key: "availableToday", label: "Vandaag beschikbaar", kind: "availableToday" });
  } else if (filters.date) {
    chips.push({ key: "date", label: filters.date, kind: "date" });
  }
  if (filters.guests) {
    const count = Number(filters.guests);
    chips.push({
      key: "guests",
      label: `${filters.guests} ${count === 1 ? "gast" : "gasten"}`,
      kind: "guests",
    });
  }
  if (filters.durationMins) {
    const hours = Number(filters.durationMins) / 60;
    chips.push({
      key: "durationMins",
      label: Number.isFinite(hours) ? `${hours} uur` : `${filters.durationMins} min`,
      kind: "durationMins",
    });
  }
  if (filters.maxPriceEur) {
    chips.push({
      key: "maxPriceEur",
      label: `Max. €${filters.maxPriceEur}`,
      kind: "maxPriceEur",
    });
  }
  for (const slug of filters.facilities) {
    chips.push({
      key: `facility-${slug}`,
      label: getFacilityLabel(slug),
      kind: "facility",
      value: slug,
    });
  }

  return chips;
}

export function countActiveSearchFilters(filters: SearchFilterSummaryInput): number {
  return buildActiveFilterChips(filters).length;
}

export function computeHoldProgressPercent(
  remainingSeconds: number,
  totalHoldSeconds = 12 * 60,
): number {
  if (totalHoldSeconds <= 0 || remainingSeconds <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((remainingSeconds / totalHoldSeconds) * 100)));
}
