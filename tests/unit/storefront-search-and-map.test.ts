import { describe, expect, it } from "vitest";
import { formatEuroCents } from "@privesauna/shared";
import {
  buildSearchQueryParams,
  buildVenueDetailHref,
  computeSuiteEffectivePriceCents,
  formatDutchDuration,
  isValidLocalDateString,
  layoutMapPins,
  matchFacilitySlugsByTerm,
  NL_MAP_OUTLINE_PATH,
  NL_MAP_VIEWBOX,
  normalizeDutchPostcodeTerms,
  parseFacilityParam,
  parseSearchPageParams,
  projectToNlMap,
  resolveSuiteEffectiveFacilities,
  resolveSuiteMatchingPricing,
  sortPublicLocationCards,
  type PublicLocationCard,
  type SearchableSuitePricingInput,
  type SearchExplorerInitialState,
} from "../../apps/web/src/lib/storefront-shared";

function makeCard(overrides: Partial<PublicLocationCard> = {}): PublicLocationCard {
  return {
    id: overrides.id ?? "loc-1",
    slug: overrides.slug ?? "sauna-test",
    name: overrides.name ?? "Sauna Test",
    summary: overrides.summary ?? null,
    city: overrides.city ?? "Utrecht",
    province: overrides.province ?? "Utrecht",
    postcode: overrides.postcode ?? "3511 AA",
    addressLine1: overrides.addressLine1 ?? "Oudegracht 10",
    latitude: overrides.latitude !== undefined ? overrides.latitude : 52.0907,
    longitude: overrides.longitude !== undefined ? overrides.longitude : 5.1214,
    cancellationPolicyType: overrides.cancellationPolicyType ?? "FLEXIBLE",
    featuredRank: overrides.featuredRank ?? null,
    ratingAvg: overrides.ratingAvg ?? 4.8,
    reviewCount: overrides.reviewCount ?? 10,
    depositBps: overrides.depositBps ?? 2500,
    facilities: overrides.facilities ?? ["finse_sauna", "jacuzzi"],
    coverImageUrl: overrides.coverImageUrl ?? null,
    minPriceCents: overrides.minPriceCents ?? 12900,
    minDurationMins: overrides.minDurationMins ?? 120,
    includedGuests: overrides.includedGuests ?? 2,
    cleaningBufferMins: overrides.cleaningBufferMins ?? 30,
    maxGuests: overrides.maxGuests ?? 4,
    suiteCount: overrides.suiteCount ?? 2,
    availableDate: overrides.availableDate ?? null,
    distanceKm: overrides.distanceKm ?? null,
    availableSlotCount: overrides.availableSlotCount ?? null,
    earliestSlotTime: overrides.earliestSlotTime ?? null,
    previewSlots: overrides.previewSlots ?? [],
  };
}

function makeInitialState(
  overrides: Partial<SearchExplorerInitialState> = {},
): SearchExplorerInitialState {
  return {
    q: "",
    city: "",
    date: "",
    durationMins: "",
    guests: "",
    minPriceEur: "",
    maxPriceEur: "",
    facilities: [],
    availableToday: false,
    lat: "",
    lng: "",
    radiusKm: "",
    sort: "recommended",
    ...overrides,
  };
}

describe("Storefront search, filter, and map helpers", () => {
  describe("isValidLocalDateString", () => {
    it("accepts real calendar dates including leap days", () => {
      expect(isValidLocalDateString("2026-11-29")).toBe(true);
      expect(isValidLocalDateString("2024-02-29")).toBe(true);
      expect(isValidLocalDateString("2026-01-01")).toBe(true);
      expect(isValidLocalDateString("2026-12-31")).toBe(true);
    });

    it("rejects impossible calendar dates and malformed inputs", () => {
      expect(isValidLocalDateString("2026-02-29")).toBe(false);
      expect(isValidLocalDateString("2026-02-31")).toBe(false);
      expect(isValidLocalDateString("2026-04-31")).toBe(false);
      expect(isValidLocalDateString("2026-13-01")).toBe(false);
      expect(isValidLocalDateString("2026-00-10")).toBe(false);
      expect(isValidLocalDateString("2026-1-5")).toBe(false);
      expect(isValidLocalDateString("not-a-date")).toBe(false);
      expect(isValidLocalDateString("")).toBe(false);
    });
  });

  describe("parseFacilityParam", () => {
    it("handles comma-separated strings, repeated query arrays, trimming, casing, and deduplication", () => {
      expect(parseFacilityParam("jacuzzi, stoombad , JACUZZI")).toEqual(["jacuzzi", "stoombad"]);
      expect(parseFacilityParam(["jacuzzi,zwembad", "stoombad", "jacuzzi"])).toEqual([
        "jacuzzi",
        "zwembad",
        "stoombad",
      ]);
      expect(parseFacilityParam(undefined)).toEqual([]);
      expect(parseFacilityParam("")).toEqual([]);
    });
  });

  describe("normalizeDutchPostcodeTerms & matchFacilitySlugsByTerm", () => {
    it("generates spaced and compact variants for Dutch postcodes and ignores non-postcodes", () => {
      expect(normalizeDutchPostcodeTerms("3511aa")).toEqual(["3511 AA", "3511AA"]);
      expect(normalizeDutchPostcodeTerms("3511 AA")).toEqual(["3511 AA", "3511AA"]);
      expect(normalizeDutchPostcodeTerms("Utrecht")).toEqual([]);
    });

    it("matches facility slugs from Dutch labels and slug keywords", () => {
      expect(matchFacilitySlugsByTerm("stoombad")).toContain("stoombad");
      expect(matchFacilitySlugsByTerm("zwem")).toContain("zwembad");
      expect(matchFacilitySlugsByTerm("infrarood")).toContain("infrarood");
      expect(matchFacilitySlugsByTerm("ab")).toEqual([]);
    });
  });

  describe("computeSuiteEffectivePriceCents", () => {
    const suiteWithOptions: SearchableSuitePricingInput = {
      minGuests: 1,
      maxGuests: 6,
      basePriceCents: 13900,
      minDurationMins: 120,
      maxDurationMins: 240,
      includedGuests: 2,
      extraGuestPriceCents: 2500,
      durationOptions: [
        { durationMins: 120, priceCents: 13900, includedGuests: 2, extraGuestPriceCents: 2500 },
        { durationMins: 180, priceCents: 18900, includedGuests: 2, extraGuestPriceCents: 3000 },
        { durationMins: 240, priceCents: 23900, includedGuests: 4, extraGuestPriceCents: 2000 },
      ],
    };

    const suiteFallback: SearchableSuitePricingInput = {
      minGuests: 2,
      maxGuests: 4,
      basePriceCents: 12000,
      minDurationMins: 120,
      maxDurationMins: 240,
      includedGuests: 2,
      extraGuestPriceCents: 2000,
      durationOptions: [],
    };

    it("returns the lowest duration price when duration is unspecified and includes extra guest surcharges", () => {
      expect(computeSuiteEffectivePriceCents(suiteWithOptions)).toBe(13900);
      expect(computeSuiteEffectivePriceCents(suiteWithOptions, { guests: 4 })).toBe(18900);
    });

    it("uses the matching duration option's includedGuests and extraGuestPriceCents overrides", () => {
      expect(
        computeSuiteEffectivePriceCents(suiteWithOptions, { durationMins: 180, guests: 4 }),
      ).toBe(18900 + 2 * 3000);
      expect(
        computeSuiteEffectivePriceCents(suiteWithOptions, { durationMins: 240, guests: 4 }),
      ).toBe(23900);
      expect(
        computeSuiteEffectivePriceCents(suiteWithOptions, { durationMins: 240, guests: 5 }),
      ).toBe(23900 + 2000);
    });

    it("returns null when a suite cannot accommodate the requested guests or duration", () => {
      expect(
        computeSuiteEffectivePriceCents(suiteWithOptions, { durationMins: 150, guests: 2 }),
      ).toBeNull();
      expect(
        computeSuiteEffectivePriceCents(suiteFallback, { durationMins: 90, guests: 2 }),
      ).toBeNull();
      expect(
        computeSuiteEffectivePriceCents(suiteFallback, { durationMins: 300, guests: 2 }),
      ).toBeNull();
      expect(computeSuiteEffectivePriceCents(suiteFallback, { guests: 1 })).toBeNull();
      expect(computeSuiteEffectivePriceCents(suiteFallback, { guests: 5 })).toBeNull();
    });

    it("scales fallback suites linearly from basePriceCents / minDurationMins like calculateSuiteQuote", () => {
      expect(
        computeSuiteEffectivePriceCents(suiteFallback, { durationMins: 180, guests: 2 }),
      ).toBe(18000);
      expect(
        computeSuiteEffectivePriceCents(suiteFallback, { durationMins: 180, guests: 3 }),
      ).toBe(20000);
    });

    it("evaluates all duration options against [minPriceCents, maxPriceCents] and guards min > max", () => {
      // 120m is €139 (below min €150), 180m is €189 (in range), 240m is €239 (above max €200)
      expect(
        resolveSuiteMatchingPricing(suiteWithOptions, {
          minPriceCents: 15000,
          maxPriceCents: 20000,
        }),
      ).toEqual({ priceCents: 18900, durationMins: 180 });

      // When no duration option falls in [14500, 18000], returns null
      expect(
        resolveSuiteMatchingPricing(suiteWithOptions, {
          minPriceCents: 14500,
          maxPriceCents: 18000,
        }),
      ).toBeNull();

      // Fallback suite without durationOptions scales up to match higher minPriceCents
      expect(
        resolveSuiteMatchingPricing(suiteFallback, {
          minPriceCents: 17000,
          maxPriceCents: 20000,
        }),
      ).toEqual({ priceCents: 18000, durationMins: 180 });

      // Inverted min > max is rejected cleanly
      expect(
        computeSuiteEffectivePriceCents(suiteWithOptions, {
          minPriceCents: 25000,
          maxPriceCents: 15000,
        }),
      ).toBeNull();
    });
  });

  describe("formatDutchDuration", () => {
    it("formats whole hours, half hours, and arbitrary minute durations in Dutch without raw decimals", () => {
      expect(formatDutchDuration(45)).toBe("45 min");
      expect(formatDutchDuration(60)).toBe("1 uur");
      expect(formatDutchDuration(80)).toBe("1 uur 20 min");
      expect(formatDutchDuration(90)).toBe("1,5 uur");
      expect(formatDutchDuration(120)).toBe("2 uur");
      expect(formatDutchDuration(135)).toBe("2 uur 15 min");
      expect(formatDutchDuration(150)).toBe("2,5 uur");
      expect(formatDutchDuration(0)).toBe("");
      expect(formatDutchDuration(Number.NaN)).toBe("");
    });
  });

  describe("resolveSuiteEffectiveFacilities", () => {
    it("keeps suite-differentiating facilities per suite while inheriting location-only facilities", () => {
      const locationFacilities = ["finse_sauna", "jacuzzi", "stoombad", "parkeren", "overnachting"];
      const allActiveSuites = [
        { facilities: ["finse_sauna", "jacuzzi"] },
        { facilities: ["finse_sauna", "jacuzzi", "stoombad"] },
      ];

      const suite1 = resolveSuiteEffectiveFacilities(
        locationFacilities,
        allActiveSuites,
        allActiveSuites[0]!,
      );
      const suite2 = resolveSuiteEffectiveFacilities(
        locationFacilities,
        allActiveSuites,
        allActiveSuites[1]!,
      );

      expect(suite1.has("stoombad")).toBe(false);
      expect(suite1.has("parkeren")).toBe(true);
      expect(suite1.has("overnachting")).toBe(true);
      expect(suite2.has("stoombad")).toBe(true);
      expect(suite2.has("parkeren")).toBe(true);
    });

    it("inherits all location facilities when suites do not define individual facility lists", () => {
      const locationFacilities = ["finse_sauna", "jacuzzi", "zwembad"];
      const allActiveSuites = [{ facilities: [] }, { facilities: [] }];
      const suiteSet = resolveSuiteEffectiveFacilities(
        locationFacilities,
        allActiveSuites,
        allActiveSuites[0]!,
      );
      expect(suiteSet.has("finse_sauna")).toBe(true);
      expect(suiteSet.has("jacuzzi")).toBe(true);
      expect(suiteSet.has("zwembad")).toBe(true);
    });
  });

  describe("sortPublicLocationCards", () => {
    it("sorts cleanly by price_asc, price_desc, rating, distance, and recommended", () => {
      const a = makeCard({
        id: "a",
        name: "Alpha",
        featuredRank: 2,
        minPriceCents: 18000,
        ratingAvg: 4.9,
        reviewCount: 20,
        distanceKm: 12.5,
      });
      const b = makeCard({
        id: "b",
        name: "Beta",
        featuredRank: null,
        minPriceCents: 11000,
        ratingAvg: 4.6,
        reviewCount: 5,
        distanceKm: 3.2,
      });
      const c = makeCard({
        id: "c",
        name: "Gamma",
        featuredRank: 1,
        minPriceCents: 14000,
        ratingAvg: 4.9,
        reviewCount: 40,
        distanceKm: null,
      });

      expect(sortPublicLocationCards([a, b, c], "price_asc").map((x) => x.id)).toEqual([
        "b",
        "c",
        "a",
      ]);
      expect(sortPublicLocationCards([a, b, c], "price_desc").map((x) => x.id)).toEqual([
        "a",
        "c",
        "b",
      ]);
      expect(sortPublicLocationCards([a, b, c], "rating").map((x) => x.id)).toEqual([
        "c",
        "a",
        "b",
      ]);
      expect(sortPublicLocationCards([a, b, c], "distance").map((x) => x.id)).toEqual([
        "b",
        "a",
        "c",
      ]);
      expect(sortPublicLocationCards([b, a, c], "recommended").map((x) => x.id)).toEqual([
        "c",
        "a",
        "b",
      ]);
    });
  });

  describe("parseSearchPageParams & buildSearchQueryParams", () => {
    it("parses repeated facilities, valid dates, geo bounds, and view=map while rejecting invalid values", () => {
      const parsed = parseSearchPageParams({
        q: "  Utrecht  ",
        facilities: ["jacuzzi,stoombad", "zwembad"],
        date: "2026-12-05",
        guests: "4",
        duration_mins: "180",
        max_price_cents: "19900",
        lat: "52.09",
        lng: "5.12",
        sort: "distance",
        view: "map",
      });

      expect(parsed.initialViewMode).toBe("map");
      expect(parsed.filters).toMatchObject({
        q: "Utrecht",
        facilities: ["jacuzzi", "stoombad", "zwembad"],
        date: "2026-12-05",
        guests: 4,
        durationMins: 180,
        maxPriceCents: 19900,
        lat: 52.09,
        lng: 5.12,
        radiusKm: 35,
        sort: "distance",
      });

      const invalid = parseSearchPageParams({
        date: "2026-02-31",
        guests: "99",
        lat: "52.09",
        sort: "bogus",
      });
      expect(invalid.filters.date).toBeUndefined();
      expect(invalid.filters.guests).toBeUndefined();
      expect(invalid.filters.lat).toBeUndefined();
      expect(invalid.filters.lng).toBeUndefined();
      expect(invalid.filters.sort).toBe("recommended");
      expect(invalid.initialViewMode).toBe("list");
    });

    it("avoids duplicating city into q, keeps available_today clean, and preserves map view when requested", () => {
      const qs = buildSearchQueryParams(
        makeInitialState({
          q: "Utrecht",
          city: "Utrecht",
          date: "2026-11-29",
          availableToday: true,
          facilities: ["jacuzzi", "stoombad"],
          guests: "2",
          sort: "price_asc",
        }),
        { includeView: true, viewMode: "map" },
      );

      expect(qs.get("city")).toBe("Utrecht");
      expect(qs.get("q")).toBeNull();
      expect(qs.get("available_today")).toBe("true");
      expect(qs.get("date")).toBeNull();
      expect(qs.get("facilities")).toBe("jacuzzi,stoombad");
      expect(qs.get("view")).toBe("map");
    });

    it("normalizes inverted min_price_cents > max_price_cents in both URL parsing and query building", () => {
      const parsed = parseSearchPageParams({
        min_price_cents: "25000",
        max_price_cents: "15000",
      });
      expect(parsed.filters.minPriceCents).toBe(15000);
      expect(parsed.filters.maxPriceCents).toBe(25000);
      expect(parsed.initialState.minPriceEur).toBe("150");
      expect(parsed.initialState.maxPriceEur).toBe("250");

      const qs = buildSearchQueryParams(
        makeInitialState({ minPriceEur: "250", maxPriceEur: "150" }),
      );
      expect(qs.get("min_price_cents")).toBe("15000");
      expect(qs.get("max_price_cents")).toBe("25000");
    });
  });

  describe("buildVenueDetailHref", () => {
    it("forwards effectiveDate, guests, and durationMins to the venue page", () => {
      expect(
        buildVenueDetailHref("het-cederhuis-utrecht", {
          effectiveDate: "2026-11-29",
          guests: 4,
          durationMins: 180,
        }),
      ).toBe("/sauna/het-cederhuis-utrecht?date=2026-11-29&guests=4&duration_mins=180");

      expect(buildVenueDetailHref("het-cederhuis-utrecht")).toBe("/sauna/het-cederhuis-utrecht");

      // Invalid calendar dates should not be forwarded
      expect(
        buildVenueDetailHref("het-cederhuis-utrecht", { effectiveDate: "2026-02-31" }),
      ).toBe("/sauna/het-cederhuis-utrecht");
    });
  });

  describe("Netherlands map projection & pin decluttering", () => {
    it("projects NL coordinates into viewBox and generates a valid closed NL outline path", () => {
      expect(NL_MAP_OUTLINE_PATH.startsWith("M")).toBe(true);
      expect(NL_MAP_OUTLINE_PATH.endsWith(" Z")).toBe(true);

      const amsterdam = projectToNlMap(52.3676, 4.9041);
      const maastricht = projectToNlMap(50.8514, 5.691);
      const groningen = projectToNlMap(53.2194, 6.5665);

      expect(groningen.y).toBeLessThan(amsterdam.y);
      expect(amsterdam.y).toBeLessThan(maastricht.y);
      expect(amsterdam.x).toBeLessThan(groningen.x);
    });

    it("declutters overlapping Randstad and same-city pins without clipping outside viewBox", () => {
      const seedLocations = [
        makeCard({
          id: "utrecht",
          name: "Het Cederhuis Utrecht",
          city: "Utrecht",
          latitude: 52.0907,
          longitude: 5.1214,
          minPriceCents: 13900,
        }),
        makeCard({
          id: "amsterdam",
          name: "Gracht Spa Amsterdam",
          city: "Amsterdam",
          latitude: 52.3676,
          longitude: 4.9041,
          minPriceCents: 16900,
        }),
        makeCard({
          id: "amsterdam-2",
          name: "Zuidas Wellness Amsterdam",
          city: "Amsterdam",
          latitude: 52.3676,
          longitude: 4.9041,
          minPriceCents: 125000,
        }),
        makeCard({
          id: "rotterdam",
          name: "Maas Retreat Rotterdam",
          city: "Rotterdam",
          latitude: 51.9244,
          longitude: 4.4777,
          minPriceCents: 12900,
        }),
        makeCard({
          id: "eindhoven",
          name: "Lichtstad Sauna Eindhoven",
          city: "Eindhoven",
          latitude: 51.4416,
          longitude: 5.4697,
          minPriceCents: 11900,
        }),
        makeCard({
          id: "unmapped",
          name: "Geen Coördinaten",
          latitude: null,
          longitude: null,
        }),
      ];

      const pins = layoutMapPins(seedLocations, formatEuroCents);
      expect(pins).toHaveLength(5);

      for (const pin of pins) {
        expect(pin.x - pin.pillWidth / 2).toBeGreaterThanOrEqual(0);
        expect(pin.x + pin.pillWidth / 2).toBeLessThanOrEqual(NL_MAP_VIEWBOX.width);
        expect(pin.y - pin.pillHeight / 2).toBeGreaterThanOrEqual(0);
        expect(pin.y + pin.pillHeight / 2).toBeLessThanOrEqual(NL_MAP_VIEWBOX.height);
      }

      const widePin = pins.find((p) => p.location.id === "amsterdam-2");
      const regularPin = pins.find((p) => p.location.id === "utrecht");
      expect(widePin!.pillWidth).toBeGreaterThan(regularPin!.pillWidth);
      expect(widePin!.wasOffset).toBe(true);

      // Verify no two rendered pills overlap each other
      for (let i = 0; i < pins.length; i += 1) {
        for (let j = i + 1; j < pins.length; j += 1) {
          const a = pins[i]!;
          const b = pins[j]!;
          const overlapsX = Math.abs(a.x - b.x) < (a.pillWidth + b.pillWidth) / 2;
          const overlapsY = Math.abs(a.y - b.y) < (a.pillHeight + b.pillHeight) / 2;
          expect(overlapsX && overlapsY).toBe(false);
        }
      }
    });
  });
});
