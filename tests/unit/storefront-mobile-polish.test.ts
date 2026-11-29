import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildActiveFilterChips,
  buildVenueGallerySlides,
  computeHoldProgressPercent,
  countActiveSearchFilters,
} from "../../apps/web/src/lib/mobile-storefront";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("mobile storefront helpers", () => {
  it("builds deterministic DEMO_MODE-safe gallery slides even when no photos are uploaded", () => {
    const slides = buildVenueGallerySlides({
      slug: "veluwe-ceder-studio",
      name: "Veluwe Ceder Studio",
      city: "Apeldoorn",
      coverImageUrl: null,
      gallery: [],
      suites: [
        {
          id: "suite-1",
          slug: "ceder-suite",
          name: "Suite Ceder",
          description: null,
          minGuests: 2,
          maxGuests: 4,
          includedGuests: 2,
          extraGuestPriceCents: 2500,
          basePriceCents: 13500,
          minDurationMins: 120,
          maxDurationMins: 240,
          cleaningBufferMins: 30,
          coverImageUrl: null,
          facilities: ["finse_sauna", "jacuzzi"],
          durationOptions: [],
        },
        {
          id: "suite-2",
          slug: "den-suite",
          name: "Suite Den",
          description: null,
          minGuests: 2,
          maxGuests: 2,
          includedGuests: 2,
          extraGuestPriceCents: 0,
          basePriceCents: 11500,
          minDurationMins: 120,
          maxDurationMins: 180,
          cleaningBufferMins: 30,
          coverImageUrl: null,
          facilities: ["stoombad"],
          durationOptions: [],
        },
      ],
    });

    expect(slides).toHaveLength(3);
    expect(slides[0]).toMatchObject({
      visualSlug: "veluwe-ceder-studio",
      imageUrl: null,
      tag: "Apeldoorn",
    });
    expect(slides[1]?.caption).toContain("Suite Ceder");
    expect(slides[1]?.caption).toContain("Finse sauna");
    expect(slides[2]?.caption).toContain("Suite Den");
  });

  it("filters unsafe URLs and deduplicates cover, gallery, and suite media URLs", () => {
    const slides = buildVenueGallerySlides({
      slug: "gracht-wellness",
      name: "Gracht Wellness",
      city: "Utrecht",
      coverImageUrl: "https://images.example.com/cover.jpg",
      gallery: [
        { url: "https://images.example.com/cover.jpg", alt: "Duplicate cover" },
        { url: "javascript:alert(1)", alt: "XSS attempt" },
        { url: "https://images.example.com/sauna-1.jpg", alt: "Houtkachel lounge" },
      ],
      suites: [
        {
          id: "s-1",
          slug: "suite-1",
          name: "Gracht Suite",
          description: null,
          minGuests: 2,
          maxGuests: 2,
          includedGuests: 2,
          extraGuestPriceCents: 0,
          basePriceCents: 12000,
          minDurationMins: 120,
          maxDurationMins: 180,
          cleaningBufferMins: 30,
          coverImageUrl: "https://images.example.com/sauna-1.jpg",
          facilities: ["jacuzzi"],
          durationOptions: [],
        },
      ],
    });

    expect(slides).toHaveLength(2);
    expect(slides[0]?.imageUrl).toBe("https://images.example.com/cover.jpg");
    expect(slides[1]?.imageUrl).toBe("https://images.example.com/sauna-1.jpg");
    expect(slides[1]?.caption).toBe("Houtkachel lounge");
  });

  it("builds removable active filter chips with accurate Dutch labels and counts", () => {
    const empty = {
      q: "",
      city: "",
      date: "",
      durationMins: "",
      guests: "",
      maxPriceEur: "",
      facilities: [],
      availableToday: false,
    };
    expect(countActiveSearchFilters(empty)).toBe(0);
    expect(buildActiveFilterChips(empty)).toEqual([]);

    const chips = buildActiveFilterChips({
      q: "Utrecht",
      city: "Utrecht",
      date: "2026-12-01",
      durationMins: "180",
      guests: "2",
      maxPriceEur: "160",
      facilities: ["jacuzzi", "finse_sauna"],
      availableToday: true,
    });

    expect(chips.map((c) => c.label)).toEqual([
      "Utrecht",
      "Vandaag beschikbaar",
      "2 gasten",
      "3 uur",
      "Max. €160",
      "Jacuzzi",
      "Finse sauna",
    ]);
    expect(countActiveSearchFilters({
      q: "",
      city: "Haarlem",
      date: "2026-12-01",
      durationMins: "",
      guests: "1",
      maxPriceEur: "",
      facilities: [],
      availableToday: false,
    })).toBe(3);
  });

  it("computes clamped checkout hold progress percentage", () => {
    expect(computeHoldProgressPercent(720, 720)).toBe(100);
    expect(computeHoldProgressPercent(360, 720)).toBe(50);
    expect(computeHoldProgressPercent(0, 720)).toBe(0);
    expect(computeHoldProgressPercent(-30, 720)).toBe(0);
    expect(computeHoldProgressPercent(900, 720)).toBe(100);
    expect(computeHoldProgressPercent(100, 0)).toBe(0);
  });
});

describe("mobile viewport, safe-area, and quiet-luxury token guardrails", () => {
  it("enables viewportFit cover, safe-area primitives, and Tailwind v3 alpha-channel RGB tokens", () => {
    const layoutTsx = readRepoFile("apps/web/src/app/[locale]/layout.tsx");
    const globalsCss = readRepoFile("apps/web/src/app/globals.css");
    const tokensCss = readRepoFile("packages/ui/src/tokens.css");
    const tailwindConfig = readRepoFile("apps/web/tailwind.config.ts");

    expect(layoutTsx).toContain('viewportFit: "cover"');
    expect(globalsCss).toContain("overflow-x: clip");
    expect(globalsCss).toContain("env(safe-area-inset-bottom");
    expect(globalsCss).toContain("env(safe-area-inset-top");

    // Tailwind v3 requires rgb(var(--...-rgb) / <alpha-value>) so opacity modifiers like /15 and /95 work
    expect(tokensCss).toContain("--ps-terracotta-rgb:");
    expect(tokensCss).toContain("--ps-terracotta-soft-rgb:");
    expect(tokensCss).toContain("--ps-ochre-rgb:");
    expect(tokensCss).toContain("--ps-sage-rgb:");
    expect(tailwindConfig).toContain("rgb(var(--ps-sage-rgb) / <alpha-value>)");
    expect(tailwindConfig).toContain("rgb(var(--ps-ochre-rgb) / <alpha-value>)");
    expect(tailwindConfig).toContain("rgb(var(--ps-terracotta-rgb) / <alpha-value>)");
    expect(tailwindConfig).toContain("rgb(var(--ps-terracotta-soft-rgb) / <alpha-value>)");
  });

  it("ensures unique SVG defs IDs, milestone-only aria-live, map pin focus rings, and dialog focus trapping", () => {
    const venueVisual = readRepoFile("apps/web/src/components/storefront/venue-visual.tsx");
    const checkoutFunnel = readRepoFile("apps/web/src/components/storefront/checkout-funnel.tsx");
    const checkoutTrustChrome = readRepoFile(
      "apps/web/src/components/storefront/checkout-trust-chrome.tsx",
    );
    const searchExplorer = readRepoFile("apps/web/src/components/storefront/search-explorer.tsx");
    const mapPanel = readRepoFile("apps/web/src/components/storefront/netherlands-map-panel.tsx");
    const siteHeader = readRepoFile("apps/web/src/components/storefront/site-header.tsx");
    const galleryShowcase = readRepoFile(
      "apps/web/src/components/storefront/suite-gallery-showcase.tsx",
    );

    // Every VenueVisual instance scopes SVG <defs> IDs via React.useId()
    expect(venueVisual).toContain("React.useId()");

    // Checkout countdown uses HoldCountdownBanner with milestone-only sr-only aria-live announcements
    expect(checkoutFunnel).toContain("<HoldCountdownBanner");
    expect(checkoutTrustChrome).toContain("state.announcementMilestone");
    expect(checkoutTrustChrome).toContain('className="sr-only" aria-live="polite"');

    // Interactive map pins expose a visible focus-visible ring
    expect(mapPanel).toContain("focus-visible:ring-2 focus-visible:ring-bronze");

    // Modal dialogs trap focus and restore focus on close via useFocusTrap
    expect(siteHeader).toContain("useFocusTrap(");
    expect(searchExplorer).toContain("useFocusTrap(");
    expect(galleryShowcase).toContain("useFocusTrap(");
  });

  it("uses quiet-luxury EigenSauna palette without purple/violet/indigo utility classes", () => {
    const filesToCheck = [
      "apps/web/src/components/storefront/site-header.tsx",
      "apps/web/src/components/storefront/search-explorer.tsx",
      "apps/web/src/components/storefront/suite-gallery-showcase.tsx",
      "apps/web/src/components/storefront/suite-booking-widget.tsx",
      "apps/web/src/components/storefront/checkout-funnel.tsx",
    ];
    const forbiddenPalette = /\b(?:bg|text|border|ring|from|to|via)-(?:purple|violet|indigo|fuchsia)-\d{2,3}\b/;
    for (const file of filesToCheck) {
      expect(readRepoFile(file), `${file} must not use purple/AI palette classes`).not.toMatch(
        forbiddenPalette,
      );
    }
  });
});
