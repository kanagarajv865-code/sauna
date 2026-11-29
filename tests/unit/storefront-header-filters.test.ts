import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nlMessages from "../../apps/web/messages/nl.json";
import enMessages from "../../apps/web/messages/en.json";
import deMessages from "../../apps/web/messages/de.json";
import {
  getVisibleWorkspaceLinks,
  isNavItemActive,
  nextMobileMenuOpenState,
} from "../../apps/web/src/lib/nav-utils";
import {
  countActiveSearchFilters,
  formatMobileFiltersToggleLabel,
  getMobileFilterToggleAriaProps,
  nextMobileFiltersOpenState,
  SEARCH_FILTERS_PANEL_ID,
} from "../../apps/web/src/lib/search-filter-utils";

describe("Storefront header workspace role-gating", () => {
  const nlWorkspaceLabels = {
    partnerPortal: nlMessages.nav.partnerPortal,
    adminConsole: nlMessages.nav.adminConsole,
  };

  it("hides /partner and /admin for unauthenticated visitors", () => {
    expect(getVisibleWorkspaceLinks(null, nlWorkspaceLabels)).toEqual([]);
    expect(getVisibleWorkspaceLinks(undefined, nlWorkspaceLabels)).toEqual([]);
  });

  it("hides /partner and /admin for regular customer accounts", () => {
    expect(
      getVisibleWorkspaceLinks(
        { hasPartnerAccess: false, hasAdminAccess: false },
        nlWorkspaceLabels,
      ),
    ).toEqual([]);
  });

  it("shows only /partner for users with partner access", () => {
    expect(
      getVisibleWorkspaceLinks(
        { hasPartnerAccess: true, hasAdminAccess: false },
        {
          partnerPortal: enMessages.nav.partnerPortal,
          adminConsole: enMessages.nav.adminConsole,
        },
      ),
    ).toEqual([
      { href: "/partner", label: enMessages.nav.partnerPortal, tone: "partner" },
    ]);
  });

  it("shows only /admin for users with admin access", () => {
    expect(
      getVisibleWorkspaceLinks(
        { hasPartnerAccess: false, hasAdminAccess: true },
        {
          partnerPortal: deMessages.nav.partnerPortal,
          adminConsole: deMessages.nav.adminConsole,
        },
      ),
    ).toEqual([
      { href: "/admin", label: deMessages.nav.adminConsole, tone: "admin" },
    ]);
  });

  it("shows both /partner and /admin in order when user has both roles", () => {
    expect(
      getVisibleWorkspaceLinks(
        { hasPartnerAccess: true, hasAdminAccess: true },
        nlWorkspaceLabels,
      ),
    ).toEqual([
      { href: "/partner", label: nlMessages.nav.partnerPortal, tone: "partner" },
      { href: "/admin", label: nlMessages.nav.adminConsole, tone: "admin" },
    ]);
  });
});

describe("Storefront header mobile menu state machine", () => {
  it("toggles open and closed on button click", () => {
    expect(nextMobileMenuOpenState(false, { type: "toggle" })).toBe(true);
    expect(nextMobileMenuOpenState(true, { type: "toggle" })).toBe(false);
  });

  it("closes on Escape key and ignores other keys", () => {
    expect(nextMobileMenuOpenState(true, { type: "keydown", key: "Escape" })).toBe(false);
    expect(nextMobileMenuOpenState(false, { type: "keydown", key: "Escape" })).toBe(false);
    expect(nextMobileMenuOpenState(true, { type: "keydown", key: "Tab" })).toBe(true);
    expect(nextMobileMenuOpenState(true, { type: "keydown", key: "Enter" })).toBe(true);
  });

  it("closes on explicit close or pathname change", () => {
    expect(nextMobileMenuOpenState(true, { type: "close" })).toBe(false);
    expect(nextMobileMenuOpenState(false, { type: "close" })).toBe(false);
    expect(nextMobileMenuOpenState(true, { type: "pathname_change" })).toBe(false);
    expect(nextMobileMenuOpenState(false, { type: "pathname_change" })).toBe(false);
  });

  it("identifies active storefront routes for aria-current=page", () => {
    expect(isNavItemActive("/zoeken", "/zoeken")).toBe(true);
    expect(isNavItemActive("/hoe-werkt-het", "/hoe-werkt-het")).toBe(true);
    expect(isNavItemActive("/cadeaubon", "/cadeaubon")).toBe(true);
    expect(isNavItemActive("/partner-worden", "/partner-worden")).toBe(true);
    expect(isNavItemActive("/partner-worden", "/partner")).toBe(false);
    expect(isNavItemActive("/account", "/account")).toBe(true);
  });
});

describe("SearchExplorer mobile filter helpers", () => {
  it("counts active filters while ignoring empty values and whitespace-only queries", () => {
    expect(
      countActiveSearchFilters({
        q: "   ",
        date: "",
        durationMins: "",
        guests: "",
        maxPriceEur: "",
        facilities: [],
        availableToday: false,
      }),
    ).toBe(0);

    expect(
      countActiveSearchFilters({
        q: "Utrecht",
        date: "2026-12-20",
        durationMins: "180",
        guests: "4",
        maxPriceEur: "220",
        facilities: ["finse_sauna", "jacuzzi"],
        availableToday: false,
      }),
    ).toBe(7);

    // availableToday counts in the date slot without double-counting when date is already set
    expect(
      countActiveSearchFilters({
        q: "",
        date: "",
        durationMins: "",
        guests: "",
        maxPriceEur: "",
        facilities: [],
        availableToday: true,
      }),
    ).toBe(1);
    expect(
      countActiveSearchFilters({
        q: "",
        date: "2026-12-20",
        durationMins: "",
        guests: "",
        maxPriceEur: "",
        facilities: [],
        availableToday: true,
      }),
    ).toBe(1);
  });

  it("formats mobile filter toggle labels across nl, en, and de catalogs", () => {
    for (const [locale, catalog] of [
      ["nl", nlMessages.search],
      ["en", enMessages.search],
      ["de", deMessages.search],
    ] as const) {
      expect(
        formatMobileFiltersToggleLabel({ isOpen: false, activeCount: 0, labels: catalog }),
        `${locale} closed 0`,
      ).toBe(catalog.filters);
      expect(
        formatMobileFiltersToggleLabel({ isOpen: false, activeCount: 3, labels: catalog }),
        `${locale} closed 3`,
      ).toBe(`${catalog.filters} (3)`);
      expect(
        formatMobileFiltersToggleLabel({ isOpen: true, activeCount: 0, labels: catalog }),
        `${locale} open 0`,
      ).toBe(catalog.hideFilters);
      expect(
        formatMobileFiltersToggleLabel({ isOpen: true, activeCount: 3, labels: catalog }),
        `${locale} open 3`,
      ).toBe(catalog.hideFilters);
    }

    expect(enMessages.search.hideFilters).not.toBe(nlMessages.search.hideFilters);
    expect(deMessages.search.hideFilters).not.toBe(nlMessages.search.hideFilters);
    expect(enMessages.search.filtersPanelAria).not.toBe(nlMessages.search.filtersPanelAria);
    expect(deMessages.search.filtersPanelAria).not.toBe(nlMessages.search.filtersPanelAria);
  });

  it("builds aria-expanded and aria-controls attributes targeting the filter panel", () => {
    expect(getMobileFilterToggleAriaProps(false)).toEqual({
      "aria-expanded": false,
      "aria-controls": SEARCH_FILTERS_PANEL_ID,
    });
    expect(getMobileFilterToggleAriaProps(true)).toEqual({
      "aria-expanded": true,
      "aria-controls": SEARCH_FILTERS_PANEL_ID,
    });
  });

  it("transitions mobile filter drawer open state on toggle, apply, reset, and close", () => {
    expect(nextMobileFiltersOpenState(false, "toggle")).toBe(true);
    expect(nextMobileFiltersOpenState(true, "toggle")).toBe(false);
    expect(nextMobileFiltersOpenState(true, "apply")).toBe(false);
    expect(nextMobileFiltersOpenState(true, "reset")).toBe(false);
    expect(nextMobileFiltersOpenState(true, "close")).toBe(false);
  });
});

describe("Storefront header and search filter accessibility contracts", () => {
  const siteHeaderSource = fs.readFileSync(
    path.resolve(process.cwd(), "apps/web/src/components/storefront/site-header.tsx"),
    "utf8",
  );
  const searchExplorerSource = fs.readFileSync(
    path.resolve(process.cwd(), "apps/web/src/components/storefront/search-explorer.tsx"),
    "utf8",
  );

  it("gates workspace links via getVisibleWorkspaceLinks and sets aria-current in SiteHeader", () => {
    expect(siteHeaderSource).toContain("getVisibleWorkspaceLinks");
    expect(siteHeaderSource).toContain('aria-current={active ? "page" : undefined}');
    expect(siteHeaderSource).toContain('aria-controls="storefront-mobile-nav"');
    expect(siteHeaderSource).toContain("aria-label={mobileNavAria}");
    expect(siteHeaderSource).not.toContain('href="/partner"');
    expect(siteHeaderSource).not.toContain('href="/admin"');
  });

  it("uses localized filter labels, aria-controls, and lg:hidden breakpoint in SearchExplorer", () => {
    expect(searchExplorerSource).toContain("getMobileFilterToggleAriaProps");
    expect(searchExplorerSource).toContain("SEARCH_FILTERS_PANEL_ID");
    expect(searchExplorerSource).toContain("aria-label={filterLabels.filtersPanelAria}");
    expect(searchExplorerSource).toContain("aria-label={filterLabels.facilitiesFilterAria}");
    expect(searchExplorerSource).toContain("aria-label={filterLabels.sortResultsAria}");
    expect(searchExplorerSource).toContain("aria-label={filterLabels.viewModeAria}");
    expect(searchExplorerSource).toContain("aria-label={filterLabels.closeFilters}");
    expect(searchExplorerSource).toContain("lg:hidden");
    expect(searchExplorerSource).not.toContain('aria-label="Alle zoekfilters"');
    expect(searchExplorerSource).not.toContain('aria-label="Filter op faciliteiten"');
    expect(searchExplorerSource).not.toContain('aria-label="Sorteer resultaten"');
    expect(searchExplorerSource).not.toContain('aria-label="Weergave"');
    expect(searchExplorerSource).not.toContain('aria-label="Sluit filters"');
  });

  it("provides localized nav.mobileNavAria and search filter keys in nl, en, and de", () => {
    for (const catalog of [nlMessages, enMessages, deMessages]) {
      expect(catalog.nav.mobileNavAria.trim().length).toBeGreaterThan(0);
      expect(catalog.search.filters.trim().length).toBeGreaterThan(0);
      expect(catalog.search.hideFilters.trim().length).toBeGreaterThan(0);
      expect(catalog.search.filtersPanelAria.trim().length).toBeGreaterThan(0);
      expect(catalog.search.facilitiesFilterAria.trim().length).toBeGreaterThan(0);
      expect(catalog.search.sortResultsAria.trim().length).toBeGreaterThan(0);
      expect(catalog.search.viewModeAria.trim().length).toBeGreaterThan(0);
      expect(catalog.search.closeFilters.trim().length).toBeGreaterThan(0);
      expect(catalog.search.clearAll.trim().length).toBeGreaterThan(0);
      expect(catalog.search.applyFilters.trim().length).toBeGreaterThan(0);
    }
    expect(enMessages.nav.mobileNavAria).not.toBe(nlMessages.nav.mobileNavAria);
    expect(deMessages.nav.mobileNavAria).not.toBe(nlMessages.nav.mobileNavAria);
    expect(enMessages.search.facilitiesFilterAria).not.toBe(nlMessages.search.facilitiesFilterAria);
    expect(deMessages.search.facilitiesFilterAria).not.toBe(nlMessages.search.facilitiesFilterAria);
  });
});
