import { describe, expect, it } from "vitest";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildLocalBusinessJsonLd,
  buildRegionCollectionJsonLd,
  buildWebSiteJsonLd,
  computePromoDiscountCents,
  DUTCH_SEO_REGIONS,
  findSeoRegion,
  generateReferralCode,
  generateVoucherCode,
  getLocalizedRegionContent,
  getRelatedSeoRegions,
} from "../../apps/web/src/lib/seo";
import {
  buildLocaleAlternates,
  buildLocalizedUrl,
} from "../../apps/web/src/i18n/urls";
import { FACILITY_OPTIONS } from "../../apps/web/src/lib/storefront-shared";
import robots from "../../apps/web/src/app/robots";
import {
  buildConsentStateFromPreferences,
  buildGtagConsentPayload,
  createDefaultConsentState,
  parseStoredConsent,
  recordAnalyticsEvent,
  resolveAnalyticsStubConfig,
} from "../../apps/web/src/lib/consent";

describe("Phase 9: SEO JSON-LD, Dutch regions & promo/voucher helpers", () => {
  it("resolves curated Dutch SEO regions case-insensitively", () => {
    expect(DUTCH_SEO_REGIONS.length).toBeGreaterThanOrEqual(8);
    expect(findSeoRegion("Amsterdam")?.province).toBe("Noord-Holland");
    expect(findSeoRegion("VELUWE")?.kind).toBe("region");
    expect(findSeoRegion("nonexistent-city")).toBeNull();
  });

  it("provides complete NL/EN/DE localized editorial copy, FAQs, valid nearby links, and valid facility filters for every SEO region", () => {
    const validFacilitySlugs = new Set(FACILITY_OPTIONS.map((f) => f.slug));
    const validRegionSlugs = new Set(DUTCH_SEO_REGIONS.map((r) => r.slug));

    for (const region of DUTCH_SEO_REGIONS) {
      for (const locale of ["nl", "en", "de"] as const) {
        const copy = getLocalizedRegionContent(region, locale);
        expect(copy.headline.length, `${region.slug}.${locale} headline`).toBeGreaterThan(10);
        expect(copy.headlineAccent.length, `${region.slug}.${locale} accent`).toBeGreaterThan(8);
        expect(copy.metaTitle, `${region.slug}.${locale} metaTitle`).toContain("EigenSauna");
        expect(copy.metaDescription.length, `${region.slug}.${locale} metaDescription`).toBeGreaterThan(60);
        expect(copy.editorialHeading.length, `${region.slug}.${locale} editorialHeading`).toBeGreaterThan(10);
        expect(copy.editorialLead.length, `${region.slug}.${locale} editorialLead`).toBeGreaterThan(40);
        expect(copy.editorialBody.length, `${region.slug}.${locale} editorialBody`).toBeGreaterThan(40);
        expect(copy.highlights).toHaveLength(3);
        expect(copy.faqs.length).toBeGreaterThanOrEqual(3);
      }

      // Unknown locale falls back cleanly to Dutch
      const fallback = getLocalizedRegionContent(region, "fr");
      expect(fallback.headline).toBe(region.copy.nl.headline);

      // Nearby region internal links must be valid and never self-referential
      expect(region.nearbySlugs.length).toBeGreaterThanOrEqual(3);
      const related = getRelatedSeoRegions(region, 3);
      expect(related).toHaveLength(3);
      for (const rel of related) {
        expect(validRegionSlugs.has(rel.slug)).toBe(true);
        expect(rel.slug).not.toBe(region.slug);
      }

      // Recommended facility quick filters must match known storefront facilities
      expect(region.recommendedFacilities.length).toBeGreaterThanOrEqual(4);
      for (const facilitySlug of region.recommendedFacilities) {
        expect(
          validFacilitySlugs.has(facilitySlug),
          `${region.slug} facility ${facilitySlug} must be valid`,
        ).toBe(true);
      }
    }
  });

  it("builds canonical as-needed localized URLs and hreflang alternates without /nl redirects", () => {
    expect(buildLocalizedUrl("https://eigensauna.nl/", "nl", "/")).toBe("https://eigensauna.nl/");
    expect(buildLocalizedUrl("https://eigensauna.nl/", "nl", "/hoe-werkt-het")).toBe(
      "https://eigensauna.nl/hoe-werkt-het",
    );
    expect(buildLocalizedUrl("https://eigensauna.nl/", "en", "/")).toBe("https://eigensauna.nl/en");
    expect(buildLocalizedUrl("https://eigensauna.nl/", "de", "/regio/veluwe")).toBe(
      "https://eigensauna.nl/de/regio/veluwe",
    );

    const alts = buildLocaleAlternates("https://eigensauna.nl", "/cadeaubon");
    expect(alts).toEqual({
      nl: "https://eigensauna.nl/cadeaubon",
      en: "https://eigensauna.nl/en/cadeaubon",
      de: "https://eigensauna.nl/de/cadeaubon",
      "x-default": "https://eigensauna.nl/cadeaubon",
    });
  });

  it("builds valid LocalBusiness, WebSite, Breadcrumb, CollectionPage/ItemList, and FAQPage JSON-LD", () => {
    const lb = buildLocalBusinessJsonLd({
      baseUrl: "https://eigensauna.nl",
      locale: "nl",
      slug: "veluwe-wellness",
      name: "Veluwe Wellness",
      description: "Privé sauna op de Veluwe",
      city: "Apeldoorn",
      postcode: "7311AA",
      addressLine1: "Boslaan 12",
      latitude: 52.21,
      longitude: 5.96,
      ratingAvg: 4.85,
      reviewCount: 14,
      minPriceCents: 12900,
      imageUrl: "https://cdn.eigensauna.nl/veluwe.jpg",
    });
    expect(lb["@type"]).toBe("HealthAndBeautyBusiness");
    expect(lb.url).toBe("https://eigensauna.nl/sauna/veluwe-wellness");
    expect(lb.image).toBe("https://cdn.eigensauna.nl/veluwe.jpg");
    expect(lb.aggregateRating?.ratingValue).toBe(4.9);

    const lbEn = buildLocalBusinessJsonLd({
      baseUrl: "https://eigensauna.nl",
      locale: "en",
      slug: "veluwe-wellness",
      name: "Veluwe Wellness",
      description: "Private sauna in the Veluwe",
      city: "Apeldoorn",
      postcode: "7311AA",
      addressLine1: "Boslaan 12",
      latitude: 52.21,
      longitude: 5.96,
      ratingAvg: 4.85,
      reviewCount: 14,
      minPriceCents: 12900,
    });
    expect(lbEn.url).toBe("https://eigensauna.nl/en/sauna/veluwe-wellness");

    const lbDe = buildLocalBusinessJsonLd({
      baseUrl: "https://eigensauna.nl",
      locale: "de",
      slug: "veluwe-wellness",
      name: "Veluwe Wellness",
      description: "Private Sauna in der Veluwe",
      city: "Apeldoorn",
      postcode: "7311AA",
      addressLine1: "Boslaan 12",
      latitude: 52.21,
      longitude: 5.96,
      ratingAvg: 4.85,
      reviewCount: 14,
      minPriceCents: 12900,
    });
    expect(lbDe.url).toBe("https://eigensauna.nl/de/sauna/veluwe-wellness");

    const webSite = buildWebSiteJsonLd("https://eigensauna.nl", "nl");
    expect(webSite["@type"]).toBe("WebSite");
    expect(webSite.url).toBe("https://eigensauna.nl/");
    expect(webSite.potentialAction.target.urlTemplate).toBe(
      "https://eigensauna.nl/zoeken?q={search_term_string}",
    );

    const crumbs = buildBreadcrumbJsonLd([
      { name: "EigenSauna", url: buildLocalizedUrl("https://eigensauna.nl", "nl", "/") },
      { name: "Veluwe", url: buildLocalizedUrl("https://eigensauna.nl", "nl", "/regio/veluwe") },
    ]);
    expect(crumbs.itemListElement).toHaveLength(2);
    expect(crumbs.itemListElement[0]?.item).toBe("https://eigensauna.nl/");

    const collection = buildRegionCollectionJsonLd({
      baseUrl: "https://eigensauna.nl",
      locale: "de",
      slug: "amsterdam",
      name: "Privatsauna in Amsterdam",
      description: "Exklusive Privatsaunen rund um Amsterdam.",
      locations: [
        {
          slug: "amsterdam-ceder",
          name: "Amsterdam Ceder Spa",
          city: "Amsterdam",
          minPriceCents: 11900,
          ratingAvg: 4.92,
          reviewCount: 18,
        },
        {
          slug: "amsterdam-unpriced",
          name: "Amsterdam Boutique Suite",
          city: "Amsterdam",
          minPriceCents: 0,
          ratingAvg: 0,
          reviewCount: 0,
        },
      ],
    });
    expect(collection["@type"]).toBe("CollectionPage");
    expect(collection.inLanguage).toBe("de");
    expect(collection.url).toBe("https://eigensauna.nl/de/regio/amsterdam");
    expect(collection.mainEntity["@type"]).toBe("ItemList");
    expect(collection.mainEntity.numberOfItems).toBe(2);
    expect(collection.mainEntity.itemListElement[0]?.item.priceRange).toBe("€119+");
    expect(collection.mainEntity.itemListElement[0]?.item.aggregateRating?.ratingValue).toBe(4.9);
    expect(collection.mainEntity.itemListElement[1]?.item.priceRange).toBe("€€");
    expect(collection.mainEntity.itemListElement[1]?.item.aggregateRating).toBeUndefined();

    const faq = buildFaqJsonLd([{ question: "Is handdoek inbegrepen?", answer: "Ja." }]);
    expect(faq["@type"]).toBe("FAQPage");
    expect(faq.mainEntity).toHaveLength(1);
  });

  it("robots rules block private routes while explicitly allowing /partner-worden across locales", () => {
    const config = robots();
    const rule = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    const allow = Array.isArray(rule?.allow) ? rule.allow : [];
    const disallow = Array.isArray(rule?.disallow) ? rule.disallow : [];

    // Private routes (default unprefixed and localized) must be disallowed
    expect(disallow).toContain("/api/");
    expect(disallow).toContain("/admin");
    expect(disallow).toContain("/*/admin");
    expect(disallow).toContain("/partner");
    expect(disallow).toContain("/*/partner");
    expect(disallow).toContain("/account");
    expect(disallow).toContain("/*/account");
    expect(disallow).toContain("/boeken/");
    expect(disallow).toContain("/*/boeken/");
    expect(disallow).toContain("/boekingen/");
    expect(disallow).toContain("/*/boekingen/");
    expect(disallow).toContain("/inloggen");
    expect(disallow).toContain("/*/inloggen");

    // Public partner recruitment and search pages must remain explicitly allowed (longest-match wins)
    expect(allow).toContain("/zoeken");
    expect(allow).toContain("/partner-worden");
    expect(allow).toContain("/en/partner-worden");
    expect(allow).toContain("/de/partner-worden");
  });

  it("calculates percentage and fixed promo discounts safely with minimum spend & capping", () => {
    const pct = computePromoDiscountCents({
      subtotalCents: 15000,
      discountType: "PERCENT_BPS",
      value: 1500, // 15%
      minSubtotalCents: 10000,
    });
    expect(pct).toEqual({ eligible: true, discountCents: 2250, finalCents: 12750 });

    const capped = computePromoDiscountCents({
      subtotalCents: 5000,
      discountType: "FIXED_CENTS",
      value: 8000,
      minSubtotalCents: 0,
    });
    expect(capped).toEqual({ eligible: true, discountCents: 5000, finalCents: 0 });

    const ineligible = computePromoDiscountCents({
      subtotalCents: 4000,
      discountType: "FIXED_CENTS",
      value: 1000,
      minSubtotalCents: 10000,
    });
    expect(ineligible.eligible).toBe(false);
    expect(ineligible.discountCents).toBe(0);

    const clampedPct = computePromoDiscountCents({
      subtotalCents: 10000,
      discountType: "PERCENT_BPS",
      value: 25000, // 250% should clamp to 100%
      minSubtotalCents: 0,
    });
    expect(clampedPct).toEqual({ eligible: true, discountCents: 10000, finalCents: 0 });
  });

  it("generates unique ES-CADEAU formatted voucher codes and ES-REF referral codes", () => {
    const a = generateVoucherCode();
    const b = generateVoucherCode();
    expect(a).toMatch(/^ES-CADEAU-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(a).not.toBe(b);

    const refA = generateReferralCode("Sanne de Vries");
    const refB = generateReferralCode();
    expect(refA).toMatch(/^ES-REF-SANN-[0-9A-F]{6}$/);
    expect(refB).toMatch(/^ES-REF-[0-9A-F]{6}$/);
  });

  it("enforces Consent Mode v2 default-denied and gates analytics events cleanly", () => {
    const defaults = createDefaultConsentState(new Date("2026-11-29T12:00:00.000Z"));
    expect(buildGtagConsentPayload(defaults)).toEqual({
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      functionality_storage: "granted",
      security_storage: "granted",
    });

    const dataLayer: Array<Record<string, unknown>> = [];
    const blocked = recordAnalyticsEvent("search_performed", { city: "Utrecht" }, defaults, dataLayer);
    expect(blocked.dispatched).toBe(false);
    expect(blocked.reason).toBe("consent_denied");
    expect(dataLayer).toHaveLength(0);

    const analyticsOnly = buildConsentStateFromPreferences({ analytics: true, marketing: false });
    expect(analyticsOnly.analytics_storage).toBe("granted");
    expect(analyticsOnly.ad_storage).toBe("denied");
    expect(parseStoredConsent(JSON.stringify(analyticsOnly))?.analytics_storage).toBe("granted");
    expect(parseStoredConsent("corrupted-json")).toBeNull();

    const allowed = recordAnalyticsEvent("search_performed", { city: "Utrecht" }, analyticsOnly, dataLayer);
    expect(allowed.dispatched).toBe(true);
    expect(dataLayer).toHaveLength(1);
    expect(dataLayer[0]?.event).toBe("search_performed");

    const stubConfig = resolveAnalyticsStubConfig({});
    expect(stubConfig.provider).toBe("stub");
    expect(stubConfig.externalScriptsEnabled).toBe(false);

    const liveGaConfig = resolveAnalyticsStubConfig({
      ANALYTICS_PROVIDER: "ga4",
      NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-TEST123456",
    });
    expect(liveGaConfig.externalScriptsEnabled).toBe(true);
  });
});
