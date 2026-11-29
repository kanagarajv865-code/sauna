import { describe, expect, it } from "vitest";
import {
  buildCancellationPolicySnapshot,
  calculateSuiteQuote,
} from "@privesauna/booking-engine";
import {
  CANCELLATION_POLICY_SUMMARY,
  getFacilityLabel,
  normalizeFacilitySlug,
  type PublicLocationDetail,
} from "../../apps/web/src/lib/storefront-shared";
import {
  buildLocationGalleryImages,
  clampGuestCount,
  collectLocationAmenities,
  computeClientQuotePreview,
  computeDepositBreakdown,
  dedupeFacilities,
  formatDepositPercentage,
  formatDurationLabel,
  formatGuestCapacity,
  formatUnavailableReason,
  getCancellationPolicyTiers,
  getEffectiveDurationOptions,
  getLocationMinPriceSummary,
  getSuiteMinPriceCents,
  isValidLocalDateString,
  parseFaqsJson,
  parseGalleryJson,
  parseRequestedBookingDate,
  resolveDurationPricing,
  resolveInitialDurationMins,
  sanitizeImageUrl,
  type PublicSuiteDetail,
} from "../../apps/web/src/lib/suite-detail";
import { buildLocalBusinessJsonLd } from "../../apps/web/src/lib/seo";

function makeSuite(overrides: Partial<PublicSuiteDetail> = {}): PublicSuiteDetail {
  return {
    id: "suite_berk",
    slug: "berk",
    name: "Suite Berk",
    description: "Privé sauna met Finse sauna, dompelbad en rustbedden.",
    facilities: ["finse_sauna", "jacuzzi", "zwembad", "luxe"],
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
      {
        durationMins: 120,
        priceCents: 11900,
        includedGuests: 2,
        extraGuestPriceCents: 2000,
      },
      {
        durationMins: 180,
        priceCents: 16500,
        includedGuests: 3,
        extraGuestPriceCents: 3000,
      },
    ],
    ...overrides,
  };
}

function makeLocation(overrides: Partial<PublicLocationDetail> = {}): PublicLocationDetail {
  return {
    id: "loc_veluwe",
    slug: "veluwe-wellness",
    name: "Veluwe Wellness",
    city: "Apeldoorn",
    province: "Gelderland",
    postcode: "7311AA",
    addressLine1: "Boslaan 12",
    latitude: 52.21,
    longitude: 5.96,
    summary: "Rustige privé sauna op de Veluwe.",
    description: "Volledig uitgeruste privé wellness in het groen.",
    directions: "Gratis parkeren voor de deur.",
    timezone: "Europe/Amsterdam",
    coverImageUrl: "/uploads/veluwe-cover.jpg",
    gallery: [
      { url: "/uploads/veluwe-cover.jpg", alt: "Dubbele omslagfoto" },
      { url: "https://cdn.eigensauna.nl/veluwe-1.jpg", alt: "Finse sauna met uitzicht" },
      { url: "javascript:alert(1)", alt: "XSS poging" },
      { url: "//evil.example/img.jpg", alt: "Protocol-relative URL" },
    ],
    facilities: ["finse_sauna", "jacuzzi"],
    cancellationPolicyType: "MODERATE",
    depositBps: 2500,
    featuredRank: 1,
    ratingAvg: 4.9,
    reviewCount: 24,
    minPriceCents: 11900,
    maxGuests: 4,
    suiteCount: 1,
    availableDate: null,
    availableSlotCount: null,
    earliestSlotTime: null,
    distanceKm: null,
    faqs: [{ question: "Is parkeren gratis?", answer: "Ja." }],
    suites: [
      makeSuite({
        coverImageUrl: "https://cdn.eigensauna.nl/suite-berk.jpg",
      }),
    ],
    addonExtras: [
      {
        id: "addon_towels",
        suiteId: null,
        name: "Badjas & handdoekenset",
        description: "Zachte badjas en 2 grote handdoeken.",
        priceCents: 950,
        pricingUnit: "PER_GUEST",
        category: "LINEN",
      },
      {
        id: "addon_champagne",
        suiteId: null,
        name: "Fles prosecco",
        description: "Gekoeld bij aankomst.",
        priceCents: 3500,
        pricingUnit: "PER_BOOKING",
        category: "FOOD_DRINK",
      },
    ],
    reviews: [],
    ...overrides,
  };
}

describe("Suite detail gallery helpers", () => {
  it("sanitizes image URLs and rejects unsafe protocols", () => {
    expect(sanitizeImageUrl("/uploads/sauna.jpg")).toBe("/uploads/sauna.jpg");
    expect(sanitizeImageUrl("https://cdn.eigensauna.nl/img.webp")).toBe(
      "https://cdn.eigensauna.nl/img.webp",
    );
    expect(sanitizeImageUrl("http://localhost:3000/img.png")).toBe(
      "http://localhost:3000/img.png",
    );
    expect(sanitizeImageUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeImageUrl("data:image/svg+xml,<svg/>")).toBeNull();
    expect(sanitizeImageUrl("//evil.example/img.jpg")).toBeNull();
    expect(sanitizeImageUrl("   ")).toBeNull();
    expect(sanitizeImageUrl(null)).toBeNull();
  });

  it("parses and validates galleryJson and faqsJson safely", () => {
    expect(
      parseGalleryJson([
        { url: "/uploads/a.jpg", alt: "  Sauna A  " },
        { url: "/uploads/a.jpg", alt: "Duplicate" },
        { url: "javascript:alert(1)", alt: "XSS" },
        { url: "", alt: "Empty" },
        null,
        { url: "https://cdn.eigensauna.nl/b.jpg" },
      ]),
    ).toEqual([
      { url: "/uploads/a.jpg", alt: "Sauna A" },
      { url: "https://cdn.eigensauna.nl/b.jpg", alt: "" },
    ]);

    expect(
      parseFaqsJson([
        { question: "  Is parkeren gratis? ", answer: " Ja. " },
        { question: "Leeg antwoord", answer: "   " },
        { question: "", answer: "Lege vraag" },
        "invalid",
      ]),
    ).toEqual([{ question: "Is parkeren gratis?", answer: "Ja." }]);
  });

  it("assembles deduplicated gallery images from cover, location gallery, and suite covers", () => {
    const location = makeLocation({
      suites: [
        makeSuite({
          id: "suite_1",
          name: "Suite Berk",
          coverImageUrl: "https://cdn.eigensauna.nl/suite-berk.jpg",
        }),
        makeSuite({
          id: "suite_2",
          name: "Suite Den",
          // Duplicate of location gallery image should stay deduplicated and gain suite tag
          coverImageUrl: "https://cdn.eigensauna.nl/veluwe-1.jpg",
        }),
        makeSuite({
          id: "suite_3",
          name: "Suite Eik",
          coverImageUrl: "javascript:alert(1)",
        }),
      ],
    });

    const items = buildLocationGalleryImages(location);
    expect(items).toEqual([
      { url: "/uploads/veluwe-cover.jpg", alt: "Veluwe Wellness" },
      {
        url: "https://cdn.eigensauna.nl/veluwe-1.jpg",
        alt: "Finse sauna met uitzicht",
        suiteId: "suite_2",
        badge: "Suite Den",
      },
      {
        url: "https://cdn.eigensauna.nl/suite-berk.jpg",
        alt: "Suite Berk — Veluwe Wellness",
        suiteId: "suite_1",
        badge: "Suite Berk",
      },
    ]);
  });

  it("returns empty gallery cleanly when location has no valid images", () => {
    const location = makeLocation({
      coverImageUrl: null,
      gallery: [],
      suites: [makeSuite({ coverImageUrl: null })],
    });
    expect(buildLocationGalleryImages(location)).toEqual([]);
  });
});

describe("Suite detail amenities helpers", () => {
  it("normalizes known slugs case-insensitively and humanizes unknown slugs", () => {
    expect(normalizeFacilitySlug(" Finse_Sauna ")).toBe("finse_sauna");
    expect(getFacilityLabel("finse_sauna")).toBe("Finse sauna");
    expect(getFacilityLabel("FINSE_SAUNA")).toBe("Finse sauna");
    expect(getFacilityLabel("  stoombad ")).toBe("Stoombad");
    expect(getFacilityLabel("koude_dompelbad")).toBe("Koude dompelbad");
    expect(getFacilityLabel("buiten-douche")).toBe("Buiten douche");
    expect(getFacilityLabel("   ")).toBe("");
  });

  it("deduplicates facilities case-insensitively and merges suite-only amenities into location amenities", () => {
    expect(dedupeFacilities(["finse_sauna", "FINSE_SAUNA", " ", "jacuzzi"])).toEqual([
      "finse_sauna",
      "jacuzzi",
    ]);

    const location = makeLocation({
      facilities: ["finse_sauna", "buiten"],
      suites: [
        makeSuite({ facilities: ["finse_sauna", "stoombad", "luxe"] }),
        makeSuite({ id: "suite_2", facilities: ["STOOMBAD", "romantisch"] }),
      ],
    });
    expect(collectLocationAmenities(location)).toEqual([
      { slug: "finse_sauna", label: "Finse sauna" },
      { slug: "buiten", label: "Buiten" },
      { slug: "stoombad", label: "Stoombad" },
      { slug: "luxe", label: "Luxe" },
      { slug: "romantisch", label: "Romantisch" },
    ]);
  });
});

describe("Suite detail pricing, duration, deposit & policy helpers", () => {
  it("derives suite and location minimum prices from duration options with basePriceCents fallback", () => {
    const withOptions = makeSuite({ basePriceCents: 14900 });
    expect(getSuiteMinPriceCents(withOptions)).toBe(11900);

    const withoutOptions = makeSuite({
      basePriceCents: 9900,
      minDurationMins: 120,
      durationOptions: [],
    });
    expect(getSuiteMinPriceCents(withoutOptions)).toBe(9900);
    expect(getEffectiveDurationOptions(withoutOptions)).toEqual([
      {
        durationMins: 120,
        priceCents: 9900,
        includedGuests: 2,
        extraGuestPriceCents: 2500,
      },
    ]);

    const summary = getLocationMinPriceSummary(makeLocation());
    expect(summary).toEqual({
      priceCents: 11900,
      durationMins: 120,
      includedGuests: 2,
    });

    const zeroSuitesLocation = makeLocation({ suites: [], minPriceCents: 0 });
    expect(getLocationMinPriceSummary(zeroSuitesLocation)).toBeNull();
  });

  it("uses duration-specific includedGuests and extraGuestPriceCents in resolveDurationPricing", () => {
    const suite = makeSuite();
    expect(resolveDurationPricing(suite, 120)).toEqual({
      durationMins: 120,
      priceCents: 11900,
      includedGuests: 2,
      extraGuestPriceCents: 2000,
    });
    expect(resolveDurationPricing(suite, 180)).toEqual({
      durationMins: 180,
      priceCents: 16500,
      includedGuests: 3,
      extraGuestPriceCents: 3000,
    });
  });

  it("matches backend calculateSuiteQuote across base, extra guests, addons, and VAT", () => {
    const suite = makeSuite();
    const durationMins = 180;
    const guestCount = 4; // 3 included for 180min, 1 extra @ 3000
    const extrasCents = 4 * 950 + 3500; // 1 PER_GUEST + 1 PER_BOOKING
    const vatRateBps = 2100;

    const clientQuote = computeClientQuotePreview({
      suite,
      durationMins,
      guestCount,
      extrasCents,
      vatRateBps,
    });

    const backendQuote = calculateSuiteQuote({
      suite: {
        basePriceCents: suite.basePriceCents,
        includedGuests: suite.includedGuests,
        extraGuestPriceCents: suite.extraGuestPriceCents,
        minGuests: suite.minGuests,
        maxGuests: suite.maxGuests,
        minDurationMins: suite.minDurationMins,
        maxDurationMins: suite.maxDurationMins,
      },
      durationOptions: suite.durationOptions.map((opt) => ({
        ...opt,
        isActive: true,
      })),
      durationMins,
      guestCount,
      extrasCents,
      vatRateBps,
    });

    expect(clientQuote.baseDurationPriceCents).toBe(backendQuote.baseDurationPriceCents);
    expect(clientQuote.extraGuestsCents).toBe(backendQuote.extraGuestsCents);
    expect(clientQuote.extrasCents).toBe(backendQuote.extrasCents);
    expect(clientQuote.subtotalCents).toBe(backendQuote.subtotalCents);
    expect(clientQuote.vatCents).toBe(backendQuote.vatCents);
    expect(clientQuote.totalCents).toBe(backendQuote.totalCents);
    expect(clientQuote.includedGuests).toBe(3);
    expect(clientQuote.extraGuestCount).toBe(1);
    expect(clientQuote.extraGuestPriceCents).toBe(3000);
    // 16500 + 3000 + (4 * 950) + 3500 = 26800
    expect(clientQuote.totalCents).toBe(26800);
  });

  it("formats durations cleanly in Dutch without floating point artifacts", () => {
    expect(formatDurationLabel(45)).toBe("45 min");
    expect(formatDurationLabel(60)).toBe("1 uur");
    expect(formatDurationLabel(90)).toBe("1,5 uur");
    expect(formatDurationLabel(120)).toBe("2 uur");
    expect(formatDurationLabel(140)).toBe("2 uur 20 min");
    expect(formatDurationLabel(150)).toBe("2,5 uur");
  });

  it("formats guest capacity without redundant ranges when min equals max", () => {
    expect(formatGuestCapacity(1, 1)).toBe("1 gast");
    expect(formatGuestCapacity(2, 2)).toBe("2 gasten");
    expect(formatGuestCapacity(2, 4)).toBe("2–4 gasten");
  });

  it("computes deposit breakdowns accurately and suppresses bogus 100% deposit claims", () => {
    expect(formatDepositPercentage(0)).toBeNull();
    expect(formatDepositPercentage(10_000)).toBeNull();
    expect(formatDepositPercentage(2500)).toBe("25%");
    expect(formatDepositPercentage(1250)).toBe("12,5%");

    expect(computeDepositBreakdown(12900, 0)).toBeNull();
    expect(computeDepositBreakdown(12900, 10_000)).toBeNull();
    expect(computeDepositBreakdown(12900, 2500)).toEqual({
      depositBps: 2500,
      percentLabel: "25%",
      depositDueCents: 3225,
      remainingCents: 9675,
    });
  });

  it("keeps storefront cancellation policy summary aligned with backend policy windows", () => {
    const flex = buildCancellationPolicySnapshot("FLEXIBLE");
    const mod = buildCancellationPolicySnapshot("MODERATE");
    const strict = buildCancellationPolicySnapshot("STRICT");

    expect(CANCELLATION_POLICY_SUMMARY.FLEXIBLE?.summary).toContain(
      `${flex.freeCancelHoursBefore} uur`,
    );
    expect(CANCELLATION_POLICY_SUMMARY.FLEXIBLE?.summary).toContain(
      `${flex.partialCancelHoursBefore} uur`,
    );
    expect(CANCELLATION_POLICY_SUMMARY.MODERATE?.summary).toContain(
      `${mod.freeCancelHoursBefore} uur`,
    );
    expect(CANCELLATION_POLICY_SUMMARY.MODERATE?.summary).toContain(
      `${mod.partialCancelHoursBefore} uur`,
    );
    expect(CANCELLATION_POLICY_SUMMARY.STRICT?.summary).toContain("7 dagen");
    expect(CANCELLATION_POLICY_SUMMARY.STRICT?.summary).toContain(
      `${strict.partialCancelHoursBefore} uur`,
    );

    const flexTiers = getCancellationPolicyTiers("FLEXIBLE");
    expect(flexTiers?.map((t) => t.label)).toEqual([
      `Tot ${flex.freeCancelHoursBefore}u vooraf`,
      `${flex.freeCancelHoursBefore}u – ${flex.partialCancelHoursBefore}u`,
      `< ${flex.partialCancelHoursBefore}u`,
    ]);

    const modTiers = getCancellationPolicyTiers("MODERATE");
    expect(modTiers?.map((t) => t.label)).toEqual([
      `Tot ${mod.freeCancelHoursBefore}u vooraf`,
      `${mod.freeCancelHoursBefore}u – ${mod.partialCancelHoursBefore}u`,
      `< ${mod.partialCancelHoursBefore}u`,
    ]);

    const strictTiers = getCancellationPolicyTiers("STRICT");
    expect(strictTiers?.map((t) => t.label)).toEqual([
      "Tot 7 dagen",
      `7 dagen – ${strict.partialCancelHoursBefore}u`,
      `< ${strict.partialCancelHoursBefore}u`,
    ]);

    expect(getCancellationPolicyTiers("CUSTOM")).toBeNull();
  });

  it("clamps guest count and initial duration safely, including suites with minGuests > 2", () => {
    expect(clampGuestCount(undefined, { minGuests: 3, maxGuests: 6, includedGuests: 3 })).toBe(3);
    expect(clampGuestCount(1, { minGuests: 3, maxGuests: 6, includedGuests: 3 })).toBe(3);
    expect(clampGuestCount(10, { minGuests: 2, maxGuests: 4, includedGuests: 2 })).toBe(4);
    expect(clampGuestCount(undefined, { minGuests: 1, maxGuests: 1, includedGuests: 1 })).toBe(1);

    // Stepping after switching from a 6-guest suite to a 1-2 guest suite must step from clamped value
    const smallSuite = { minGuests: 1, maxGuests: 2, includedGuests: 2 };
    expect(Math.max(smallSuite.minGuests, clampGuestCount(6, smallSuite) - 1)).toBe(1);
    const largeSuite = { minGuests: 3, maxGuests: 6, includedGuests: 3 };
    expect(Math.min(largeSuite.maxGuests, clampGuestCount(1, largeSuite) + 1)).toBe(4);

    const suite = makeSuite();
    expect(resolveInitialDurationMins(suite, 180)).toBe(180);
    expect(resolveInitialDurationMins(suite, 999)).toBe(120);
    expect(resolveInitialDurationMins(suite, undefined)).toBe(120);
  });

  it("validates requested booking dates and rejects invalid or past dates", () => {
    expect(isValidLocalDateString("2026-11-30")).toBe(true);
    expect(isValidLocalDateString("2026-02-29")).toBe(false);
    expect(isValidLocalDateString("2026-02-31")).toBe(false);
    expect(isValidLocalDateString("2024-02-29")).toBe(true);
    expect(isValidLocalDateString("not-a-date")).toBe(false);

    expect(parseRequestedBookingDate("2026-12-05", "2026-11-29", "2026-11-30")).toBe("2026-12-05");
    expect(parseRequestedBookingDate("2026-11-29", "2026-11-29", "2026-11-30")).toBe("2026-11-29");
    expect(parseRequestedBookingDate("2026-11-28", "2026-11-29", "2026-11-30")).toBe("2026-11-30");
    expect(parseRequestedBookingDate("2026-02-31", "2026-11-29", "2026-11-30")).toBe("2026-11-30");
  });

  it("maps internal unavailableReason enum codes to Dutch customer-facing copy", () => {
    expect(formatUnavailableReason("CLOSED_ON_DATE")).toContain("gesloten");
    expect(formatUnavailableReason("CALENDAR_SYNC_UNHEALTHY")).toContain("live agenda");
    expect(formatUnavailableReason("SUITE_INACTIVE")).toContain("niet boekbaar");
    expect(formatUnavailableReason("LOCATION_INACTIVE")).toContain("niet boekbaar");
    expect(formatUnavailableReason("UNKNOWN_INTERNAL_CODE")).not.toContain("UNKNOWN_INTERNAL_CODE");
    expect(formatUnavailableReason(null)).toContain("Geen vrije tijdslots");
  });

  it("does not emit '€0+' in LocalBusiness JSON-LD when minPriceCents is 0 or null", () => {
    const zeroPriceLd = buildLocalBusinessJsonLd({
      baseUrl: "https://eigensauna.nl",
      locale: "nl",
      slug: "empty-venue",
      name: "Empty Venue",
      description: "Test",
      city: "Utrecht",
      postcode: "3511AA",
      addressLine1: "Straat 1",
      latitude: null,
      longitude: null,
      ratingAvg: 0,
      reviewCount: 0,
      minPriceCents: 0,
    });
    expect(zeroPriceLd.priceRange).toBe("€€");
  });
});
