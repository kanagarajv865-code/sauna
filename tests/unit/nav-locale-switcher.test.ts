import { describe, expect, it } from "vitest";
import {
  buildLocalizedTarget,
  FOOTER_REGIONS,
  isNavItemActive,
  LOCALE_OPTIONS,
  sanitizeNextPath,
} from "../../apps/web/src/lib/nav-utils";
import { DUTCH_SEO_REGIONS } from "../../apps/web/src/lib/seo";
import { routing } from "../../apps/web/src/i18n/routing";

describe("Navigation & Locale Switcher utilities", () => {
  it("preserves query parameters when building localized switch targets", () => {
    const params = new URLSearchParams({ city: "Utrecht", guests: "2" });
    expect(buildLocalizedTarget("/zoeken", params)).toBe("/zoeken?city=Utrecht&guests=2");
    expect(buildLocalizedTarget("/sauna/veluwe-spa", "date=2026-12-20")).toBe(
      "/sauna/veluwe-spa?date=2026-12-20",
    );
    expect(buildLocalizedTarget("/sauna/veluwe-spa", "?date=2026-12-20")).toBe(
      "/sauna/veluwe-spa?date=2026-12-20",
    );
    expect(buildLocalizedTarget("/cadeaubon", new URLSearchParams())).toBe("/cadeaubon");
    expect(buildLocalizedTarget("/", null)).toBe("/");
    expect(buildLocalizedTarget("zoeken", null)).toBe("/zoeken");
  });

  it("matches active navigation items accurately for root, nested, and exact routes", () => {
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/zoeken", "/")).toBe(false);

    expect(isNavItemActive("/zoeken", "/zoeken")).toBe(true);
    expect(isNavItemActive("/zoeken/", "/zoeken")).toBe(true);
    expect(isNavItemActive("/zoeken/utrecht", "/zoeken")).toBe(true);
    expect(isNavItemActive("/zoeken-extra", "/zoeken")).toBe(false);

    expect(isNavItemActive("/partner", "/partner", { exact: true })).toBe(true);
    expect(isNavItemActive("/partner/boekingen", "/partner", { exact: true })).toBe(false);
    expect(isNavItemActive("/partner/boekingen", "/partner/boekingen")).toBe(true);

    expect(isNavItemActive("/admin", "/admin", { exact: true })).toBe(true);
    expect(isNavItemActive("/admin/financien", "/admin", { exact: true })).toBe(false);
    expect(isNavItemActive("/admin/financien", "/admin/financien")).toBe(true);
  });

  it("exposes metadata for every configured routing locale", () => {
    const codes = LOCALE_OPTIONS.map((o) => o.code);
    expect(codes).toEqual([...routing.locales]);
    for (const option of LOCALE_OPTIONS) {
      expect(option.shortLabel.length).toBe(2);
      expect(option.nativeName.length).toBeGreaterThan(2);
    }
  });

  it("only links to valid SEO regions in the storefront footer", () => {
    const validSlugs = new Set(DUTCH_SEO_REGIONS.map((r) => r.slug));
    expect(FOOTER_REGIONS.length).toBeGreaterThanOrEqual(4);
    for (const region of FOOTER_REGIONS) {
      expect(validSlugs.has(region.slug), `Footer region ${region.slug} must exist in DUTCH_SEO_REGIONS`).toBe(true);
    }
  });

  it("sanitizes ?next= redirect targets and strips leading locale prefixes to prevent double-locale redirects", () => {
    expect(sanitizeNextPath(null)).toBeNull();
    expect(sanitizeNextPath(undefined)).toBeNull();
    expect(sanitizeNextPath("")).toBeNull();
    expect(sanitizeNextPath("https://evil.example/account")).toBeNull();
    expect(sanitizeNextPath("//evil.example/account")).toBeNull();
    expect(sanitizeNextPath("/\\evil.example/account")).toBeNull();
    expect(sanitizeNextPath("/en//evil.example")).toBeNull();
    expect(sanitizeNextPath("/en/\\evil.example")).toBeNull();

    expect(sanitizeNextPath("/account")).toBe("/account");
    expect(sanitizeNextPath("/en/account")).toBe("/account");
    expect(sanitizeNextPath("/nl/partner/boekingen?tab=upcoming")).toBe("/partner/boekingen?tab=upcoming");
    expect(sanitizeNextPath("/de/zoeken#map")).toBe("/zoeken#map");
    expect(sanitizeNextPath("/en")).toBe("/");
    expect(sanitizeNextPath("/en/")).toBe("/");
    expect(sanitizeNextPath("/en?foo=bar")).toBe("/?foo=bar");
    expect(sanitizeNextPath("/de#top")).toBe("/#top");
    expect(sanitizeNextPath("/nl/en/account")).toBe("/account");
    expect(sanitizeNextPath("/english-sauna")).toBe("/english-sauna");
  });
});
