import { describe, expect, it } from "vitest";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildLocalBusinessJsonLd,
  computePromoDiscountCents,
  DUTCH_SEO_REGIONS,
  findSeoRegion,
  generateReferralCode,
  generateVoucherCode,
} from "../../apps/web/src/lib/seo";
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

  it("builds valid LocalBusiness, Breadcrumb, and FAQPage JSON-LD", () => {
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
    });
    expect(lb["@type"]).toBe("HealthAndBeautyBusiness");
    expect(lb.aggregateRating?.ratingValue).toBe(4.9);

    const crumbs = buildBreadcrumbJsonLd([
      { name: "EigenSauna", url: "https://eigensauna.nl/nl" },
      { name: "Veluwe", url: "https://eigensauna.nl/nl/regio/veluwe" },
    ]);
    expect(crumbs.itemListElement).toHaveLength(2);

    const faq = buildFaqJsonLd([{ question: "Is handdoek inbegrepen?", answer: "Ja." }]);
    expect(faq["@type"]).toBe("FAQPage");
    expect(faq.mainEntity).toHaveLength(1);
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
