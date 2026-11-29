import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildGallerySlides,
  buildQuickDateOptions,
  computeReviewCategoryAverages,
  formatDurationHoursLabel,
  formatReviewDateDutch,
  groupSlotsByDaypart,
  MAX_GALLERY_SLIDES,
  resolveGalleryLightboxKey,
} from "../../apps/web/src/lib/suite-detail-helpers";
import type { PublicLocationDetail } from "../../apps/web/src/lib/storefront-shared";
import nlMessages from "../../apps/web/messages/nl.json";
import enMessages from "../../apps/web/messages/en.json";
import deMessages from "../../apps/web/messages/de.json";

const repoRoot = path.resolve(process.cwd());

function makeSampleLocation(
  overrides: Partial<PublicLocationDetail> = {},
): PublicLocationDetail {
  return {
    id: "loc_1",
    slug: "veluwe-wellness",
    name: "Veluwe Wellness",
    city: "Apeldoorn",
    province: "Gelderland",
    postcode: "7311AA",
    addressLine1: "Boslaan 12",
    latitude: 52.21,
    longitude: 5.96,
    summary: "Besloten wellness aan de rand van de Veluwe.",
    description: "Volledig privé sauna en jacuzzi met uitzicht op het groen.",
    directions: "Gratis parkeren op eigen terrein.",
    timezone: "Europe/Amsterdam",
    coverImageUrl: null,
    facilities: ["finse_sauna", "jacuzzi"],
    cancellationPolicyType: "MODERATE",
    depositBps: 2500,
    featuredRank: 1,
    ratingAvg: 4.8,
    reviewCount: 2,
    minPriceCents: 12900,
    maxGuests: 4,
    suiteCount: 2,
    availableDate: null,
    availableSlotCount: null,
    earliestSlotTime: null,
    distanceKm: null,
    gallery: [],
    faqs: [],
    suites: [
      {
        id: "suite_1",
        slug: "ceder-suite",
        name: "Ceder Suite",
        description: "Finse cederhout-sauna met privé jacuzzi.",
        facilities: ["finse_sauna", "jacuzzi"],
        coverImageUrl: null,
        minGuests: 2,
        maxGuests: 4,
        includedGuests: 2,
        basePriceCents: 12900,
        extraGuestPriceCents: 2500,
        minDurationMins: 120,
        maxDurationMins: 240,
        cleaningBufferMins: 30,
        durationOptions: [
          { durationMins: 120, priceCents: 12900, includedGuests: 2, extraGuestPriceCents: 2500 },
          { durationMins: 180, priceCents: 17900, includedGuests: 2, extraGuestPriceCents: 2500 },
        ],
      },
      {
        id: "suite_2",
        slug: "thermaal-suite",
        name: "Thermaal Suite",
        description: "Ruime wellness-suite met dompelbad.",
        facilities: ["stoombad", "zwembad"],
        coverImageUrl: "https://media.eigensauna.nl/suites/thermaal.jpg",
        minGuests: 2,
        maxGuests: 6,
        includedGuests: 2,
        basePriceCents: 15900,
        extraGuestPriceCents: 3000,
        minDurationMins: 120,
        maxDurationMins: 240,
        cleaningBufferMins: 30,
        durationOptions: [],
      },
    ],
    addonExtras: [],
    reviews: [
      {
        id: "rev_1",
        ratingOverall: 5,
        ratingCleanliness: 5,
        ratingPrivacy: 5,
        ratingFacilities: 4,
        ratingValue: 5,
        comment: "Prachtige, smetteloze suite.",
        partnerReply: null,
        partnerRepliedAt: null,
        customerFirstName: "Lotte",
        suiteName: "Ceder Suite",
        createdAt: "2026-11-15T14:00:00.000Z",
      },
      {
        id: "rev_2",
        ratingOverall: 4,
        ratingCleanliness: 4,
        ratingPrivacy: 5,
        ratingFacilities: 5,
        ratingValue: 4,
        comment: "Heerlijk ontspannen middag gehad.",
        partnerReply: "Dankjewel voor jullie bezoek!",
        partnerRepliedAt: "2026-11-16T09:00:00.000Z",
        customerFirstName: "Bram",
        suiteName: "Thermaal Suite",
        createdAt: "2026-11-16T08:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

describe("Suite detail visual craft helpers", () => {
  it("builds a 5-frame gallery deduplicating uploaded images and filling architectural fallbacks", () => {
    const loc = makeSampleLocation({
      coverImageUrl: "https://media.eigensauna.nl/cover.jpg",
      gallery: [
        { url: "https://media.eigensauna.nl/cover.jpg", alt: "Duplicate cover" },
        { url: "https://media.eigensauna.nl/lounge.jpg", alt: "Lounge" },
      ],
    });
    const slides = buildGallerySlides(loc);
    expect(slides).toHaveLength(5);
    expect(slides[0]?.imageUrl).toBe("https://media.eigensauna.nl/cover.jpg");
    expect(slides[1]?.imageUrl).toBe("https://media.eigensauna.nl/lounge.jpg");
    expect(slides[2]?.imageUrl).toBe("https://media.eigensauna.nl/suites/thermaal.jpg");
    expect(slides[3]?.imageUrl).toBeNull();
    expect(slides[4]?.imageUrl).toBeNull();
  });

  it("groups live time slots into Dutch dayparts and omits empty groups", () => {
    const groups = groupSlotsByDaypart([
      {
        startUtc: "2026-12-01T08:30:00Z",
        endUtc: "2026-12-01T10:30:00Z",
        startLocalTime: "09:30",
        endLocalTime: "11:30",
        durationMins: 120,
      },
      {
        startUtc: "2026-12-01T17:00:00Z",
        endUtc: "2026-12-01T19:00:00Z",
        startLocalTime: "18:00",
        endLocalTime: "20:00",
        durationMins: 120,
      },
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Ochtend", "Avond"]);
    expect(groups[0]?.slots).toHaveLength(1);
    expect(groups[1]?.slots).toHaveLength(1);
  });

  it("computes rounded category averages for verified reviews", () => {
    const loc = makeSampleLocation();
    expect(computeReviewCategoryAverages(loc.reviews)).toEqual({
      cleanliness: 4.5,
      privacy: 5,
      facilities: 4.5,
      value: 4.5,
    });
    expect(computeReviewCategoryAverages([])).toBeNull();
  });

  it("builds 3 quick-date choices and formats Dutch durations and review dates", () => {
    const dates = buildQuickDateOptions("2026-11-30");
    expect(dates.map((d) => d.isoDate)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
    ]);
    expect(dates.map((d) => d.label)).toEqual(["Vandaag", "Morgen", "Overmorgen"]);
    expect(formatDurationHoursLabel(120)).toBe("2 uur");
    expect(formatDurationHoursLabel(150)).toBe("2,5 uur");
    expect(formatReviewDateDutch("2026-11-15T14:00:00.000Z")).toBe("15 nov 2026");
  });

  it("drops unsafe/duplicate URLs, caps slides at MAX_GALLERY_SLIDES, and fills 5 balanced frames for 0–4 photos", () => {
    const unsafeLoc = makeSampleLocation({
      coverImageUrl: "javascript:alert(1)",
      gallery: [
        { url: "data:image/svg+xml,<svg></svg>", alt: "svg" },
        { url: "/api/v1/admin/finance", alt: "csrf" },
        { url: "   ", alt: "blank" },
        {
          url: "/uploads/partner/org_123/1700000000-abcdef123456.webp",
          alt: "  Cederhout sauna met uitzicht  ",
        },
      ],
      suites: [
        {
          ...makeSampleLocation().suites[0]!,
          coverImageUrl: null,
        },
      ],
    });
    const slides = buildGallerySlides(unsafeLoc);
    expect(slides).toHaveLength(5);
    expect(slides[0]?.imageUrl).toBe("/uploads/partner/org_123/1700000000-abcdef123456.webp");
    expect(slides[0]?.alt).toBe("Cederhout sauna met uitzicht");
    expect(slides.slice(1).every((s) => s.imageUrl === null)).toBe(true);

    // 0 uploaded photos (DEMO_MODE) still produces 5 architectural frames with zero grid gaps
    const demoLoc = makeSampleLocation({
      coverImageUrl: null,
      gallery: [],
      suites: [{ ...makeSampleLocation().suites[0]!, coverImageUrl: null }],
    });
    const demoSlides = buildGallerySlides(demoLoc);
    expect(demoSlides).toHaveLength(5);
    expect(demoSlides.every((s) => s.imageUrl === null)).toBe(true);
    expect(demoSlides[0]?.alt).toContain("Veluwe Wellness");

    // Caps large galleries at MAX_GALLERY_SLIDES
    const largeLoc = makeSampleLocation({
      coverImageUrl: null,
      gallery: Array.from({ length: 40 }, (_, i) => ({
        url: `https://cdn.eigensauna.nl/venues/photo-${i}.jpg`,
        alt: "",
      })),
    });
    const capped = buildGallerySlides(largeLoc);
    expect(capped).toHaveLength(MAX_GALLERY_SLIDES);
    expect(capped[0]?.alt).toBe("Veluwe Wellness impressie 1");
  });

  it("maps lightbox keyboard controls including wrapping arrows, Home, End, and Escape", () => {
    expect(resolveGalleryLightboxKey("ArrowRight", 0, 4)).toEqual({ type: "goto", index: 1 });
    expect(resolveGalleryLightboxKey("ArrowRight", 3, 4)).toEqual({ type: "goto", index: 0 });
    expect(resolveGalleryLightboxKey("ArrowLeft", 0, 4)).toEqual({ type: "goto", index: 3 });
    expect(resolveGalleryLightboxKey("Home", 2, 4)).toEqual({ type: "goto", index: 0 });
    expect(resolveGalleryLightboxKey("End", 0, 4)).toEqual({ type: "goto", index: 3 });
    expect(resolveGalleryLightboxKey("Escape", 1, 4)).toEqual({ type: "close" });
    expect(resolveGalleryLightboxKey("Enter", 1, 4)).toEqual({ type: "noop" });
    expect(resolveGalleryLightboxKey("ArrowRight", 0, 0)).toEqual({ type: "noop" });
  });

  it("uses RGB-channel Tailwind color tokens so opacity modifiers work on canvas, surface, and charcoal", () => {
    const tokensCss = fs.readFileSync(path.join(repoRoot, "packages/ui/src/tokens.css"), "utf8");
    const tailwindConfig = fs.readFileSync(
      path.join(repoRoot, "apps/web/tailwind.config.ts"),
      "utf8",
    );

    for (const token of [
      "--ps-canvas-rgb:",
      "--ps-surface-rgb:",
      "--ps-charcoal-rgb:",
      "--ps-charcoal-deep-rgb:",
      "--ps-bronze-rgb:",
    ]) {
      expect(tokensCss).toContain(token);
    }

    expect(tailwindConfig).toContain("rgb(var(--ps-canvas-rgb) / <alpha-value>)");
    expect(tailwindConfig).toContain("rgb(var(--ps-surface-rgb) / <alpha-value>)");
    expect(tailwindConfig).toContain("rgb(var(--ps-charcoal-deep-rgb) / <alpha-value>)");
  });

  it("keeps one consolidated gallery implementation with centralized i18n, preserved alt text, and backdrop close", () => {
    // No duplicate parallel gallery/lightbox files
    expect(
      fs.existsSync(path.join(repoRoot, "apps/web/src/components/storefront/venue-gallery.tsx")),
    ).toBe(false);
    expect(
      fs.existsSync(path.join(repoRoot, "apps/web/src/components/storefront/venue-lightbox.tsx")),
    ).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, "apps/web/src/lib/venue-gallery.ts"))).toBe(false);

    const showcase = fs.readFileSync(
      path.join(repoRoot, "apps/web/src/components/storefront/suite-gallery-showcase.tsx"),
      "utf8",
    );
    const visual = fs.readFileSync(
      path.join(repoRoot, "apps/web/src/components/storefront/venue-visual.tsx"),
      "utf8",
    );
    const page = fs.readFileSync(
      path.join(repoRoot, "apps/web/src/app/[locale]/(storefront)/sauna/[slug]/page.tsx"),
      "utf8",
    );

    expect(showcase).toContain('useTranslations("gallery")');
    expect(showcase).toContain("resolveGalleryLightboxKey");
    expect(showcase).toContain("handleBackdropClick");
    expect(showcase).toContain('role="dialog"');
    expect(showcase).toContain('aria-modal="true"');
    expect(showcase).toContain("Tab");
    expect(showcase).not.toContain('alt=""');
    expect(visual).toContain("onError");
    expect(page).toContain('getTranslations("gallery")');
    expect(page).toContain("<SuiteGalleryShowcase");

    // Centralized gallery translations exist across nl, en, de
    expect(nlMessages.gallery.close).toBe("Sluiten");
    expect(enMessages.gallery.close).toBe("Close");
    expect(deMessages.gallery.close).toBe("Schließen");
  });
});
