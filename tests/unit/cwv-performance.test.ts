import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatAmsterdamDate,
  formatAmsterdamDateTime,
  formatAmsterdamTime,
  formatIsoLocalDate,
} from "@privesauna/shared/format";
import { isLocalPartnerUploadUrl, isSafeMediaImageUrl } from "@privesauna/shared/media-url";
import { formatEuroCents } from "@privesauna/shared/money";
import {
  buildLocalOptimizedImageSrc,
  buildLocalOptimizedImageSrcSet,
} from "../../apps/web/src/components/storefront/venue-visual";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("Core Web Vitals performance guardrails", () => {
  it("keeps browser-safe shared subpath modules free of luxon, zod, and Node built-ins", () => {
    const subpathFiles = [
      "packages/shared/src/format.ts",
      "packages/shared/src/media-url.ts",
      "packages/shared/src/money.ts",
    ];
    for (const file of subpathFiles) {
      const source = readRepoFile(file);
      expect(source, `${file} should not import luxon`).not.toMatch(/from\s+["']luxon["']/);
      expect(source, `${file} should not import zod`).not.toMatch(/from\s+["']zod["']/);
      expect(source, `${file} should not import node: modules`).not.toMatch(/from\s+["']node:/);
    }

    const sampleDate = new Date("2026-07-15T12:30:00Z");
    expect(formatAmsterdamDateTime(sampleDate)).toContain("14:30");
    expect(formatAmsterdamTime(sampleDate)).toBe("14:30");
    expect(formatAmsterdamDate(sampleDate)).toContain("15");
    expect(formatIsoLocalDate(sampleDate)).toBe("2026-07-15");
    expect(formatEuroCents(14500)).toContain("145,00");
    expect(isLocalPartnerUploadUrl("/uploads/partner/org1/a.webp")).toBe(true);
    expect(isLocalPartnerUploadUrl("/api/v1/uploads/partner/org1/a.webp")).toBe(true);
    expect(isLocalPartnerUploadUrl("/uploads/partner/a.webp")).toBe(false);
    expect(isLocalPartnerUploadUrl("https://cdn.example.com/a.webp")).toBe(false);
    expect(isSafeMediaImageUrl("https://cdn.example.com/sauna.webp")).toBe(true);
    expect(isSafeMediaImageUrl("javascript:alert(1)")).toBe(false);
  });

  it("prevents storefront and booking client components from importing the heavy @privesauna/shared barrel", () => {
    const storefrontClients = [
      "apps/web/src/components/storefront/search-explorer.tsx",
      "apps/web/src/components/storefront/location-editorial-row.tsx",
      "apps/web/src/components/storefront/netherlands-map-panel.tsx",
      "apps/web/src/components/storefront/suite-booking-widget.tsx",
      "apps/web/src/components/storefront/suite-detail-workspace.tsx",
      "apps/web/src/components/storefront/suite-gallery-showcase.tsx",
      "apps/web/src/components/storefront/checkout-funnel.tsx",
      "apps/web/src/components/storefront/checkout-trust-chrome.tsx",
      "apps/web/src/components/storefront/booking-status-view.tsx",
      "apps/web/src/components/storefront/account-dashboard.tsx",
      "apps/web/src/components/storefront/gift-voucher-client.tsx",
      "apps/web/src/components/storefront/venue-visual.tsx",
      "apps/web/src/components/storefront/region-venue-card.tsx",
      "apps/web/src/components/storefront/booking-funnel-chrome.tsx",
      "apps/web/src/components/storefront/states/expired-hold-state.tsx",
      "apps/web/src/components/storefront/states/payment-failed-state.tsx",
      "apps/web/src/lib/booking-funnel-helpers.ts",
      "apps/web/src/lib/storefront-shared.ts",
      "apps/web/src/lib/suite-detail.ts",
      "apps/web/src/lib/suite-detail-helpers.ts",
    ];
    for (const file of storefrontClients) {
      const source = readRepoFile(file);
      expect(
        source,
        `${file} must import browser-safe subpaths (@privesauna/shared/money, /format, /media-url) instead of the full barrel`,
      ).not.toMatch(/import\s+(?!type\b)[\s\S]*?from\s+["']@privesauna\/shared["']/);
    }
  });

  it("preloads primary woff2 fonts, provides metric-matched fallbacks, and trims client i18n payload", () => {
    const layoutTsx = readRepoFile("apps/web/src/app/[locale]/layout.tsx");
    const tokensCss = readRepoFile("packages/ui/src/tokens.css");
    const nextConfig = readRepoFile("apps/web/next.config.ts");

    expect(layoutTsx).toContain("preload(");
    expect(layoutTsx).toContain("fraunces-latin-full-normal.woff2");
    expect(layoutTsx).toContain("plus-jakarta-sans-latin-wght-normal.woff2");
    expect(layoutTsx).toContain("ConsentBannerLoader");
    expect(layoutTsx).toContain("clientMessages");
    expect(layoutTsx).toContain("allMessages.states");
    expect(layoutTsx).toContain("allMessages.gallery");
    expect(layoutTsx).toContain("allMessages.checkoutTrust");
    expect(layoutTsx).toContain("allMessages.localeSwitcher");

    expect(tokensCss).toContain('"Fraunces Fallback"');
    expect(tokensCss).toContain('"Plus Jakarta Sans Fallback"');
    expect(tokensCss).toContain("size-adjust:");

    expect(nextConfig).toContain("image/avif");
    expect(nextConfig).toContain("image/webp");
    expect(nextConfig).toContain("optimizePackageImports");
  });

  it("uses dynamic imports for non-critical interactive modules without duplicating default consent sync", () => {
    const searchExplorer = readRepoFile("apps/web/src/components/storefront/search-explorer.tsx");
    const consentLoader = readRepoFile("apps/web/src/components/consent/consent-banner-loader.tsx");

    expect(searchExplorer).toContain('import dynamic from "next/dynamic"');
    expect(searchExplorer).toContain('import("./netherlands-map-panel")');
    expect(consentLoader).toContain('import dynamic from "next/dynamic"');
    expect(consentLoader).toContain('import("./consent-banner")');
    expect(consentLoader).toContain("syncOnMount={false}");
  });

  it("preserves accessibility and controlled state contracts on SuiteGalleryShowcase, NetherlandsMapPanel, SuiteBookingWidget, and CheckoutFunnel", () => {
    const gallery = readRepoFile("apps/web/src/components/storefront/suite-gallery-showcase.tsx");
    const mapPanel = readRepoFile("apps/web/src/components/storefront/netherlands-map-panel.tsx");
    const bookingWidget = readRepoFile(
      "apps/web/src/components/storefront/suite-booking-widget.tsx",
    );
    const checkoutTrustChrome = readRepoFile(
      "apps/web/src/components/storefront/checkout-trust-chrome.tsx",
    );

    // SuiteGalleryShowcase: full WAI-ARIA tab pattern with roving tabIndex and keyboard nav, locked aspect ratio, LCP priority.
    expect(gallery).toContain('role="tablist"');
    expect(gallery).toContain('role="tab"');
    expect(gallery).toContain('role="tabpanel"');
    expect(gallery).toContain("aria-controls={mobilePanelId}");
    expect(gallery).toContain("tabIndex={active ? 0 : -1}");
    expect(gallery).toContain('event.key === "ArrowRight"');
    expect(gallery).toContain("aspect-[16/10]");
    expect(gallery).toContain("priority");

    // NetherlandsMapPanel: native accessible <button> price pins with aria-pressed and aria-label.
    expect(mapPanel).toContain("<button");
    expect(mapPanel).toContain("aria-pressed={isSelected}");
    expect(mapPanel).toContain("aria-label=");

    // SuiteBookingWidget: controlled selectedSuiteId preserved + synchronous normalization.
    expect(bookingWidget).toContain("selectedSuiteId?: string");
    expect(bookingWidget).toMatch(/onSelectSuite\?:\s*\(?\(suiteId:\s*string\)\s*=>\s*void/);
    expect(bookingWidget).toContain("effectiveDurationMins");
    expect(bookingWidget).toContain("effectiveGuestCount");
    expect(bookingWidget).toContain("effectiveAddonIds");

    // HoldCountdownBanner: role="timer" without 1Hz aria-live spam.
    expect(checkoutTrustChrome).toContain('role="timer"');
  });

  it("builds responsive Next.js image optimizer srcSet for local partner uploads", () => {
    const src = buildLocalOptimizedImageSrc("/uploads/partner/org1/hero.webp", 1080);
    const srcSet = buildLocalOptimizedImageSrcSet("/uploads/partner/org1/hero.webp");

    expect(src).toBe("/_next/image?url=%2Fuploads%2Fpartner%2Forg1%2Fhero.webp&w=1080&q=75");
    expect(srcSet).toContain("384w");
    expect(srcSet).toContain("750w");
    expect(srcSet).toContain("1440w");
  });
});
