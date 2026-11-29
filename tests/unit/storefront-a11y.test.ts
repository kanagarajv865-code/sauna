import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { designTokens } from "@privesauna/ui";
import {
  getFocusableElements,
  getNextRovingIndex,
  trapTabKey,
} from "../../apps/web/src/lib/a11y";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

function parseCssHexTokens(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  const regex = /(--ps-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(css)) !== null) {
    out[match[1]!] = match[2]!.toLowerCase();
  }
  return out;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = Math.max(relativeLuminance(hexA), relativeLuminance(hexB));
  const l2 = Math.min(relativeLuminance(hexA), relativeLuminance(hexB));
  return (l1 + 0.05) / (l2 + 0.05);
}

describe("WCAG 2.1 AA bronze/beige & semantic palette contrast", () => {
  it("meets AA >= 4.5:1 text contrast on bronze, beige, sand, and status tokens", () => {
    const tokensCss = readRepoFile("packages/ui/src/tokens.css");
    const tokens = parseCssHexTokens(tokensCss);

    const textPairs: Array<[string, string, string]> = [
      ["bronze on off-white canvas", tokens["--ps-bronze"]!, tokens["--ps-canvas"]!],
      ["bronze on elevated white", tokens["--ps-bronze"]!, tokens["--ps-surface-elevated"]!],
      ["bronze on warm beige surface", tokens["--ps-bronze"]!, tokens["--ps-surface"]!],
      ["bronze on warm sand surface", tokens["--ps-bronze"]!, tokens["--ps-surface-muted"]!],
      ["bronze hover on off-white canvas", tokens["--ps-bronze-hover"]!, tokens["--ps-canvas"]!],
      ["bronze ink on bronze soft badge", tokens["--ps-bronze-ink"]!, tokens["--ps-bronze-soft"]!],
      ["bronze ink on warm beige", tokens["--ps-bronze-ink"]!, tokens["--ps-surface"]!],
      ["muted ink on canvas", tokens["--ps-ink-muted"]!, tokens["--ps-canvas"]!],
      ["muted ink on warm beige", tokens["--ps-ink-muted"]!, tokens["--ps-surface"]!],
      ["muted ink on warm sand", tokens["--ps-ink-muted"]!, tokens["--ps-surface-muted"]!],
      ["ochre on ochre soft badge", tokens["--ps-ochre"]!, tokens["--ps-ochre-soft"]!],
      ["ochre on canvas", tokens["--ps-ochre"]!, tokens["--ps-canvas"]!],
      ["sage on sage soft badge", tokens["--ps-sage"]!, tokens["--ps-sage-soft"]!],
      ["terracotta on terracotta soft", tokens["--ps-terracotta"]!, tokens["--ps-terracotta-soft"]!],
    ];

    for (const [label, fg, bg] of textPairs) {
      expect(fg, `missing fg token for ${label}`).toBeDefined();
      expect(bg, `missing bg token for ${label}`).toBeDefined();
      expect(contrastRatio(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }

    // WCAG 1.4.11 Non-text Contrast (>= 3.0:1 for form control borders)
    const uiBorderPairs: Array<[string, string, string]> = [
      ["border-strong on canvas", tokens["--ps-border-strong"]!, tokens["--ps-canvas"]!],
      ["border-strong on white", tokens["--ps-border-strong"]!, tokens["--ps-surface-elevated"]!],
      ["border-strong on warm beige", tokens["--ps-border-strong"]!, tokens["--ps-surface"]!],
    ];
    for (const [label, fg, bg] of uiBorderPairs) {
      expect(contrastRatio(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(3.0);
    }

    // Keep JS design tokens aligned with CSS custom properties
    expect(designTokens.colors.mutedBronze.toLowerCase()).toBe(tokens["--ps-bronze"]);
    expect(designTokens.colors.mutedBronzeHover.toLowerCase()).toBe(tokens["--ps-bronze-hover"]);
    expect(designTokens.colors.ochre.toLowerCase()).toBe(tokens["--ps-ochre"]);
    expect(designTokens.colors.stoneBorderStrong.toLowerCase()).toBe(tokens["--ps-border-strong"]);
  });

  it("exposes semantic status tokens in Tailwind config so alert/status classes render", () => {
    const tailwindConfig = readRepoFile("apps/web/tailwind.config.ts");
    for (const token of [
      'sage: "rgb(var(--ps-sage-rgb) / <alpha-value>)"',
      '"sage-soft": "rgb(var(--ps-sage-soft-rgb) / <alpha-value>)"',
      'ochre: "rgb(var(--ps-ochre-rgb) / <alpha-value>)"',
      '"ochre-soft": "rgb(var(--ps-ochre-soft-rgb) / <alpha-value>)"',
      'terracotta: "rgb(var(--ps-terracotta-rgb) / <alpha-value>)"',
      '"terracotta-soft": "rgb(var(--ps-terracotta-soft-rgb) / <alpha-value>)"',
    ]) {
      expect(tailwindConfig).toContain(token);
    }
  });
});

describe("keyboard roving focus & dialog focus trap helpers", () => {
  it("computes roving indices across horizontal, vertical, Home, and End keys", () => {
    expect(getNextRovingIndex("ArrowRight", 0, 3, "horizontal")).toBe(1);
    expect(getNextRovingIndex("ArrowRight", 2, 3, "horizontal")).toBe(0);
    expect(getNextRovingIndex("ArrowLeft", 0, 3, "horizontal")).toBe(2);
    expect(getNextRovingIndex("ArrowDown", 0, 3, "horizontal")).toBeNull();
    expect(getNextRovingIndex("ArrowDown", 1, 4, "both")).toBe(2);
    expect(getNextRovingIndex("ArrowUp", 0, 4, "both")).toBe(3);
    expect(getNextRovingIndex("Home", 2, 4, "both")).toBe(0);
    expect(getNextRovingIndex("End", 1, 4, "both")).toBe(3);
    expect(getNextRovingIndex("Enter", 1, 4, "both")).toBeNull();
    expect(getNextRovingIndex("ArrowRight", 0, 0, "both")).toBeNull();
  });

  it("traps Tab and Shift+Tab inside a dialog container without escaping", () => {
    function makeFakeFocusable(id: string) {
      return {
        id,
        hidden: false,
        focus: vi.fn(),
        hasAttribute: () => false,
        getAttribute: () => null,
        closest: () => null,
      } as unknown as HTMLElement;
    }

    const first = makeFakeFocusable("first");
    const middle = makeFakeFocusable("middle");
    const last = makeFakeFocusable("last");
    const outside = makeFakeFocusable("outside");
    const focusables = [first, middle, last];

    const container = {
      hidden: false,
      focus: vi.fn(),
      getAttribute: () => null,
      closest: () => null,
      querySelectorAll: () => focusables,
      contains: (node: unknown) => focusables.includes(node as HTMLElement),
    } as unknown as HTMLElement;

    // Tab from last wraps to first
    const tabFromLast = { key: "Tab", shiftKey: false, preventDefault: vi.fn() };
    expect(trapTabKey(tabFromLast, container, last)).toBe(true);
    expect(tabFromLast.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);

    // Shift+Tab from first wraps to last
    const shiftTabFromFirst = { key: "Tab", shiftKey: true, preventDefault: vi.fn() };
    expect(trapTabKey(shiftTabFromFirst, container, first)).toBe(true);
    expect(shiftTabFromFirst.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(1);

    // Tab from middle lets native focus advance
    const tabFromMiddle = { key: "Tab", shiftKey: false, preventDefault: vi.fn() };
    expect(trapTabKey(tabFromMiddle, container, middle)).toBe(false);
    expect(tabFromMiddle.preventDefault).not.toHaveBeenCalled();

    // Tab while focus is outside pulls focus into container
    const tabFromOutside = { key: "Tab", shiftKey: false, preventDefault: vi.fn() };
    expect(trapTabKey(tabFromOutside, container, outside)).toBe(true);
    expect(first.focus).toHaveBeenCalledTimes(2);

    // Non-Tab key is ignored
    const escapeEvt = { key: "Escape", shiftKey: false, preventDefault: vi.fn() };
    expect(trapTabKey(escapeEvt, container, first)).toBe(false);
    expect(escapeEvt.preventDefault).not.toHaveBeenCalled();

    // Hidden containers yield zero focusables so hidden responsive drawers do not trap focus
    const hiddenContainer = {
      hidden: true,
      focus: vi.fn(),
      getAttribute: () => null,
      closest: () => null,
      querySelectorAll: () => focusables,
      contains: () => true,
    } as unknown as HTMLElement;
    expect(getFocusableElements(hiddenContainer)).toEqual([]);
  });
});

describe("storefront & booking funnel accessibility regression guards", () => {
  it("defines global :focus-visible outline and a focusable #main-content skip target", () => {
    const globalsCss = readRepoFile("apps/web/src/app/globals.css");
    const layoutTsx = readRepoFile("apps/web/src/app/[locale]/(storefront)/layout.tsx");
    const headerTsx = readRepoFile("apps/web/src/components/storefront/site-header.tsx");

    expect(globalsCss).toContain("a:focus-visible");
    expect(globalsCss).toContain("outline: 2px solid var(--ps-bronze)");
    expect(headerTsx).toContain('href="#main-content"');
    expect(layoutTsx).toContain('<main id="main-content" tabIndex={-1}');
  });

  it("enforces modal focus traps on mobile drawer, cookie preferences dialog, and gallery lightbox", () => {
    const headerTsx = readRepoFile("apps/web/src/components/storefront/site-header.tsx");
    const consentTsx = readRepoFile("apps/web/src/components/consent/consent-banner.tsx");
    const galleryTsx = readRepoFile("apps/web/src/components/storefront/suite-gallery-showcase.tsx");

    expect(headerTsx).toContain("useFocusTrap");
    expect(headerTsx).toContain('role="dialog"');
    expect(headerTsx).toContain('aria-modal="true"');
    expect(headerTsx).toContain('(min-width: 1024px)');

    expect(consentTsx).toContain("useFocusTrap");
    expect(consentTsx).toContain('aria-modal={isModal ? "true" : "false"}');
    expect(consentTsx).toContain('aria-labelledby="consent-dialog-title"');
    expect(consentTsx).toContain('aria-describedby="consent-dialog-description"');

    expect(galleryTsx).toContain("useFocusTrap");
    expect(galleryTsx).toContain('role="dialog"');
    expect(galleryTsx).toContain('aria-modal="true"');
  });

  it("wires keyboard nav and Dutch ARIA labels across locale switcher, search, booking, and checkout", () => {
    const localeTsx = readRepoFile("apps/web/src/components/locale-switcher.tsx");
    const searchTsx = readRepoFile("apps/web/src/components/storefront/search-explorer.tsx");
    const bookingTsx = readRepoFile("apps/web/src/components/storefront/suite-booking-widget.tsx");
    const checkoutTsx = readRepoFile("apps/web/src/components/storefront/checkout-funnel.tsx");
    const voucherTsx = readRepoFile("apps/web/src/components/storefront/gift-voucher-client.tsx");
    const saunaPageTsx = readRepoFile("apps/web/src/app/[locale]/(storefront)/sauna/[slug]/page.tsx");
    const regionPageTsx = readRepoFile("apps/web/src/app/[locale]/(storefront)/regio/[slug]/page.tsx");

    // Locale switcher (localized group label via i18n + roving keyboard focus)
    expect(localeTsx).toContain("getNextRovingIndex");
    expect(localeTsx).toContain('aria-label={groupAriaLabel}');
    expect(localeTsx).toContain('useTranslations("localeSwitcher")');

    // Search explorer filters drawer focus trap, localized ARIA controls, view toggle, live region, and accessible map pins
    const mapPanelTsx = readRepoFile("apps/web/src/components/storefront/netherlands-map-panel.tsx");
    expect(searchTsx).toContain("useFocusTrap");
    expect(searchTsx).toContain("getMobileFilterToggleAriaProps");
    expect(searchTsx).toContain("SEARCH_FILTERS_PANEL_ID");
    expect(searchTsx).toContain('aria-haspopup="dialog"');
    expect(searchTsx).toContain("aria-label={filterLabels.viewModeAria}");
    expect(searchTsx).toContain("aria-label={filterLabels.facilitiesFilterAria}");
    expect(searchTsx).toContain("aria-pressed={active}");
    expect(searchTsx).toContain('role="status"');
    expect(searchTsx).not.toContain("#9a7448");
    expect(mapPanelTsx).toContain('type="button"');
    expect(mapPanelTsx).toContain("aria-pressed={isSelected}");

    // Suite booking widget radiogroups, keyboard nav, and valid direct-child <fieldset><legend>
    expect(bookingTsx).toContain('role="radiogroup"');
    expect(bookingTsx).toContain('role="radio"');
    expect(bookingTsx).toContain("aria-checked={active}");
    expect(bookingTsx).toContain("getNextRovingIndex");
    expect(bookingTsx).toMatch(/<fieldset[^>]*>\s*<legend\s+id="booking-suite-legend"/);
    expect(bookingTsx).toMatch(/<fieldset[^>]*>\s*<legend\s+id="booking-duration-legend"/);
    expect(bookingTsx).toMatch(/<fieldset[^>]*>\s*<legend\s+id="booking-slots-legend"/);

    // Checkout funnel heading, milestone-only timer (never per-second aria-live on visual ticker), autocomplete
    const checkoutChromeTsx = readRepoFile(
      "apps/web/src/components/storefront/checkout-trust-chrome.tsx",
    );
    expect(checkoutTsx).toContain("<h1");
    expect(checkoutChromeTsx).toContain('role="timer"');
    expect(checkoutChromeTsx).toContain('className="sr-only" aria-live="polite"');
    expect(checkoutTsx).toContain('autoComplete="name"');
    expect(checkoutTsx).toContain('autoComplete="email"');
    expect(checkoutTsx).toContain('autoComplete="tel"');

    // Gift voucher labeled form controls
    for (const id of [
      "voucher-purchaser-name",
      "voucher-purchaser-email",
      "voucher-recipient-name",
      "voucher-recipient-email",
      "voucher-personal-message",
      "voucher-lookup-code",
      "referral-owner-name",
      "referral-owner-email",
      "voucher-newsletter-email",
    ]) {
      expect(voucherTsx).toContain(`htmlFor="${id}"`);
      expect(voucherTsx).toContain(`id="${id}"`);
    }

    // Dutch breadcrumb landmarks (localized via i18n on /regio/[slug])
    const nlMessages = readRepoFile("apps/web/messages/nl.json");
    expect(saunaPageTsx).toContain('aria-label="Kruimelpad"');
    expect(saunaPageTsx).toContain('aria-current="page"');
    expect(regionPageTsx).toContain('aria-label={t("breadcrumbAria")}');
    expect(nlMessages).toContain('"breadcrumbAria": "Kruimelpad"');
    expect(regionPageTsx).toContain('aria-current="page"');
  });
});
