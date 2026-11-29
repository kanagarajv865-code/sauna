import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  clampGuestsForSuite,
  resolveDurationForSuite,
  resolveInitialSuiteSelection,
  type SuiteSelectionCandidate,
} from "../../apps/web/src/lib/suite-detail-helpers";
import { getVisibleWorkspaceLinks } from "../../apps/web/src/lib/nav-utils";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

function hexToRgbChannels(hex: string): string {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

const SAMPLE_SUITES: SuiteSelectionCandidate[] = [
  {
    id: "suite-duo",
    minGuests: 2,
    maxGuests: 2,
    minDurationMins: 120,
    durationOptions: [
      { durationMins: 120, priceCents: 11900 },
      { durationMins: 180, priceCents: 15900 },
    ],
  },
  {
    id: "suite-group-short",
    minGuests: 2,
    maxGuests: 6,
    minDurationMins: 120,
    durationOptions: [
      { durationMins: 120, priceCents: 14900 },
      { durationMins: 180, priceCents: 19900 },
    ],
  },
  {
    id: "suite-group-extended",
    minGuests: 2,
    maxGuests: 6,
    minDurationMins: 180,
    durationOptions: [
      { durationMins: 180, priceCents: 21900 },
      { durationMins: 240, priceCents: 26900 },
    ],
  },
];

describe("storefront competitor-audit bugfixes", () => {
  it("registers semantic sage, ochre, and terracotta color utilities with alpha support matching tokens.css hex values", () => {
    const tokensCss = readRepoFile("packages/ui/src/tokens.css");
    const tailwindConfig = readRepoFile("apps/web/tailwind.config.ts");

    const semanticNames = [
      "sage",
      "sage-soft",
      "ochre",
      "ochre-soft",
      "terracotta",
      "terracotta-soft",
    ] as const;

    for (const name of semanticNames) {
      const hexMatch = tokensCss.match(new RegExp(`--ps-${name}:\\s*(#[0-9a-fA-F]{6});`));
      const rgbMatch = tokensCss.match(new RegExp(`--ps-${name}-rgb:\\s*([0-9]+\\s+[0-9]+\\s+[0-9]+);`));
      expect(hexMatch, `missing --ps-${name}`).not.toBeNull();
      expect(rgbMatch, `missing --ps-${name}-rgb`).not.toBeNull();
      expect(rgbMatch![1]).toBe(hexToRgbChannels(hexMatch![1]!));
      expect(tailwindConfig).toContain(`rgb(var(--ps-${name}-rgb) / <alpha-value>)`);
    }
  });

  it("reads voucher and referral responses without a nonexistent json.data wrapper and hides raw API routes", () => {
    const client = readRepoFile("apps/web/src/components/storefront/gift-voucher-client.tsx");

    expect(client).not.toContain("json.data.");
    expect(client).not.toContain("/api/v1/promos/validate");
    expect(client).toContain("json.voucher");
    expect(client).toContain("json.code");
  });

  it("shows the mobile/tablet filter toggle below lg and forwards guests and duration_mins through SuiteDetailWorkspace", () => {
    const explorer = readRepoFile("apps/web/src/components/storefront/search-explorer.tsx");
    const saunaPage = readRepoFile("apps/web/src/app/[locale]/(storefront)/sauna/[slug]/page.tsx");
    const workspace = readRepoFile("apps/web/src/components/storefront/suite-detail-workspace.tsx");
    const widget = readRepoFile("apps/web/src/components/storefront/suite-booking-widget.tsx");

    expect(explorer).not.toContain('className="md:hidden"');
    expect(explorer).toContain('className="lg:hidden"');
    expect(explorer).toContain('params.set("guests", filters.guests)');
    expect(explorer).toContain('params.set("duration_mins", filters.durationMins)');

    expect(saunaPage).toContain("defaultGuests={requestedGuests}");
    expect(saunaPage).toContain("defaultDurationMins={requestedDurationMins}");
    expect(workspace).toContain("defaultGuests={defaultGuests}");
    expect(workspace).toContain("defaultDurationMins={defaultDurationMins}");
    expect(widget).toContain("defaultGuests?: number");
    expect(widget).toContain("defaultDurationMins?: number");
  });

  it("prefers a suite matching both defaultGuests and defaultDurationMins before falling back", () => {
    // Matches both guests=4 and duration=240 -> picks suite-group-extended over suite-group-short
    expect(
      resolveInitialSuiteSelection(SAMPLE_SUITES, {
        defaultGuests: 4,
        defaultDurationMins: 240,
      })?.id,
    ).toBe("suite-group-extended");

    // Matches guests=4 (duration 300 unsupported anywhere) -> falls back to first guest-compatible suite
    expect(
      resolveInitialSuiteSelection(SAMPLE_SUITES, {
        defaultGuests: 4,
        defaultDurationMins: 300,
      })?.id,
    ).toBe("suite-group-short");

    // Duration-only preference (240 mins) -> picks the suite that offers 240 mins
    expect(
      resolveInitialSuiteSelection(SAMPLE_SUITES, {
        defaultDurationMins: 240,
      })?.id,
    ).toBe("suite-group-extended");

    // Guests exceed all suites -> falls back to first suite
    expect(
      resolveInitialSuiteSelection(SAMPLE_SUITES, {
        defaultGuests: 10,
      })?.id,
    ).toBe("suite-duo");

    // Empty suite list -> null
    expect(resolveInitialSuiteSelection([], { defaultGuests: 2 })).toBeNull();
  });

  it("clamps guest count and resolves duration safely against the chosen suite", () => {
    const duoSuite = SAMPLE_SUITES[0]!;
    const extendedSuite = SAMPLE_SUITES[2]!;

    expect(clampGuestsForSuite(duoSuite, 1)).toBe(2);
    expect(clampGuestsForSuite(duoSuite, 5)).toBe(2);
    expect(clampGuestsForSuite(extendedSuite, 4)).toBe(4);
    expect(clampGuestsForSuite(extendedSuite, undefined)).toBe(2);
    expect(clampGuestsForSuite(null, 3)).toBe(3);

    expect(resolveDurationForSuite(extendedSuite, 240)).toBe(240);
    expect(resolveDurationForSuite(extendedSuite, 120)).toBe(180);
    expect(resolveDurationForSuite(duoSuite, undefined)).toBe(120);
    expect(resolveDurationForSuite(null, 150)).toBe(150);
  });

  it("gates partner and admin portal links in the mobile drawer behind role access checks", () => {
    const header = readRepoFile("apps/web/src/components/storefront/site-header.tsx");
    const mobileDrawerStart = header.indexOf("{mobileOpen ? (");
    expect(mobileDrawerStart).toBeGreaterThan(-1);

    const mobileDrawer = header.slice(mobileDrawerStart);
    expect(header).toContain("getVisibleWorkspaceLinks(user");
    expect(mobileDrawer).toContain("workspaceLinks.length > 0");
    expect(mobileDrawer).not.toContain('href="/partner"');
    expect(mobileDrawer).not.toContain('href="/admin"');

    const labels = { partnerPortal: "Partnerportaal", adminConsole: "Beheer" };
    expect(getVisibleWorkspaceLinks(null, labels)).toEqual([]);
    expect(
      getVisibleWorkspaceLinks({ hasPartnerAccess: false, hasAdminAccess: false }, labels),
    ).toEqual([]);
    expect(
      getVisibleWorkspaceLinks({ hasPartnerAccess: true, hasAdminAccess: false }, labels).map(
        (l) => l.href,
      ),
    ).toEqual(["/partner"]);
    expect(
      getVisibleWorkspaceLinks({ hasPartnerAccess: false, hasAdminAccess: true }, labels).map(
        (l) => l.href,
      ),
    ).toEqual(["/admin"]);
  });
});
