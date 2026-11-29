import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  amsterdamWallClockToUtcIso,
  computePayoutComposition,
  extractOutboundIcalUrl,
  formatAmsterdamShortTime,
  formatDutchDateRange,
  formatDutchDayHeader,
  formatDutchDuration,
  formatDutchShortDate,
  getAddonCategoryLabel,
  getBookingStatusMeta,
  getCalendarDayRange,
  getCalendarHealthMeta,
  getCalendarProviderLabel,
  getConflictSeverityMeta,
  getEventLocalDateAmsterdam,
  getInvoiceTypeLabel,
  getLocationStatusMeta,
  getPartnerOrgStatusMeta,
  getPartnerRoleLabel,
  getPayoutScheduleLabel,
  getPayoutStatusMeta,
  getSuiteStatusMeta,
  shiftIsoDate,
} from "../../apps/web/src/lib/partner-format";

describe("partner dashboard Dutch formatting & calendar helpers", () => {
  it("translates all partner-facing booking, location, suite, org, payout, and invoice statuses to Dutch", () => {
    const bookingStatuses = [
      "CONFIRMED",
      "PENDING_PAYMENT",
      "COMPLETED",
      "CANCELLED_BY_CUSTOMER",
      "CANCELLED_BY_PARTNER",
      "CANCELLED_BY_ADMIN",
      "NO_SHOW",
      "EXPIRED",
      "REFUNDED",
      "PARTIALLY_REFUNDED",
    ];
    for (const status of bookingStatuses) {
      const meta = getBookingStatusMeta(status);
      expect(meta.label).not.toBe(status);
      expect(meta.label.length).toBeGreaterThan(2);
    }

    expect(getLocationStatusMeta("ACTIVE").label).toBe("Live & boekbaar");
    expect(getLocationStatusMeta("PENDING_APPROVAL").label).toBe("In beoordeling");
    expect(getSuiteStatusMeta("ACTIVE").label).toBe("Actief");
    expect(getPartnerOrgStatusMeta("ACTIVE").label).toBe("Actieve partner");
    expect(getPartnerRoleLabel("OWNER")).toBe("Eigenaar");
    expect(getPartnerRoleLabel("MANAGER")).toBe("Manager");
    expect(getPartnerRoleLabel("STAFF")).toBe("Medewerker");
    expect(getPayoutScheduleLabel("BIWEEKLY")).toBe("Tweewekelijks");
    expect(getPayoutStatusMeta("PAID").label).toBe("Uitbetaald");
    expect(getInvoiceTypeLabel("CUSTOMER_BOOKING")).toBe("Klantfactuur");
    expect(getInvoiceTypeLabel("CREDIT_NOTE")).toBe("Creditnota");
    expect(getAddonCategoryLabel("FOOD_DRINK")).toBe("Eten & drinken");
    expect(getCalendarProviderLabel("MICROSOFT")).toBe("Microsoft 365");
    expect(getConflictSeverityMeta("CRITICAL").label).toBe("Kritiek");
    expect(getCalendarHealthMeta("HEALTHY", true).label).toBe("Gesynchroniseerd");
    expect(getCalendarHealthMeta("STALE", false).label).toBe("Verouderd");
  });

  it("buckets calendar events by Europe/Amsterdam local date rather than UTC date", () => {
    // 22:30 UTC in summer (CEST = UTC+2) is already 00:30 the next day in Amsterdam
    expect(getEventLocalDateAmsterdam("2026-07-15T22:30:00.000Z")).toBe("2026-07-16");
    expect(formatAmsterdamShortTime("2026-07-15T22:30:00.000Z")).toBe("00:30");

    // 23:15 UTC in winter (CET = UTC+1) is 00:15 the next day in Amsterdam
    expect(getEventLocalDateAmsterdam("2026-12-01T23:15:00.000Z")).toBe("2026-12-02");
    expect(formatAmsterdamShortTime("2026-12-01T23:15:00.000Z")).toBe("00:15");
  });

  it("converts full ISO UTC timestamps to Europe/Amsterdam before formatting Dutch dates and ranges", () => {
    // 22:30 UTC in summer (CEST) belongs to 16 jul 2026 in Amsterdam, not 15 jul 2026
    expect(formatDutchShortDate("2026-07-15T22:30:00.000Z")).toContain("16");
    expect(formatDutchShortDate("2026-07-15T22:30:00.000Z")).not.toContain("15");

    // 23:15 UTC in winter (CET) belongs to 2 dec 2026 in Amsterdam, not 1 dec 2026
    expect(formatDutchShortDate("2026-12-01T23:15:00.000Z")).toContain("2");
    expect(formatDutchDateRange("2026-07-15T22:30:00.000Z", "2026-07-20T22:30:00.000Z")).toContain(
      "16",
    );
    expect(formatDutchDateRange("2026-07-15T22:30:00.000Z", "2026-07-20T22:30:00.000Z")).toContain(
      "21",
    );
  });

  it("parses datetime-local wall-clock inputs explicitly in Europe/Amsterdam (CET and CEST)", () => {
    // Summer time (CEST = UTC+2): 12:00 Amsterdam -> 10:00 UTC
    expect(amsterdamWallClockToUtcIso("2026-07-15T12:00")).toBe("2026-07-15T10:00:00.000Z");
    // Winter time (CET = UTC+1): 12:00 Amsterdam -> 11:00 UTC
    expect(amsterdamWallClockToUtcIso("2026-12-01T12:00")).toBe("2026-12-01T11:00:00.000Z");
    // Invalid input returns null
    expect(amsterdamWallClockToUtcIso("not-a-date")).toBeNull();
  });

  it("shifts ISO calendar dates cleanly across month and leap-year boundaries", () => {
    expect(shiftIsoDate("2026-11-29", 7)).toBe("2026-12-06");
    expect(shiftIsoDate("2026-01-03", -7)).toBe("2025-12-27");
    expect(shiftIsoDate("2028-02-28", 1)).toBe("2028-02-29");
    expect(getCalendarDayRange("2026-11-29", 7)).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
  });

  it("formats Dutch day headers and detects today and weekends", () => {
    // 2026-11-29 is a Sunday
    const sun = formatDutchDayHeader("2026-11-29", "2026-11-29");
    expect(sun.isToday).toBe(true);
    expect(sun.isWeekend).toBe(true);
    expect(sun.dayNumber).toBe("29");

    // 2026-11-30 is a Monday
    const mon = formatDutchDayHeader("2026-11-30", "2026-11-29");
    expect(mon.isToday).toBe(false);
    expect(mon.isWeekend).toBe(false);
  });

  it("extracts outbound iCal URLs from the current API payload shape and legacy feedUrl", () => {
    expect(
      extractOutboundIcalUrl(
        { outboundIcalFeed: { token: "tok123", feedPath: "/api/v1/ical/tok123.ics" } },
        "https://eigensauna.nl",
      ),
    ).toBe("https://eigensauna.nl/api/v1/ical/tok123.ics");

    expect(
      extractOutboundIcalUrl(
        { feedUrl: "https://eigensauna.nl/api/v1/ical/legacy.ics" },
        "https://eigensauna.nl",
      ),
    ).toBe("https://eigensauna.nl/api/v1/ical/legacy.ics");

    expect(extractOutboundIcalUrl({}, "https://eigensauna.nl")).toBeNull();
  });

  it("formats Dutch durations and date ranges cleanly", () => {
    expect(formatDutchDuration(45)).toBe("45 min");
    expect(formatDutchDuration(90)).toBe("1,5 uur");
    expect(formatDutchDuration(120)).toBe("2 uur");
    expect(formatDutchDuration(135)).toBe("2u 15m");
    expect(formatDutchDateRange("2026-11-01", "2026-11-15")).toContain("–");
  });

  it("computes payout composition percentages cleanly without exceeding 100%", () => {
    expect(
      computePayoutComposition({
        grossCents: 0,
        commissionCents: 0,
        refundCents: 0,
        netCents: 0,
      }),
    ).toEqual({
      netPct: 0,
      commissionPct: 0,
      refundPct: 0,
    });

    const normal = computePayoutComposition({
      grossCents: 10000,
      commissionCents: 1200,
      refundCents: 0,
      netCents: 8800,
    });
    expect(normal).toEqual({ netPct: 88, commissionPct: 12, refundPct: 0 });

    const withRefund = computePayoutComposition({
      grossCents: 10000,
      commissionCents: 1200,
      refundCents: 2000,
      netCents: 6800,
    });
    expect(withRefund.netPct + withRefund.commissionPct + withRefund.refundPct).toBe(100);
    expect(withRefund.refundPct).toBe(20);
  });

  it("exposes semantic wellness color tokens in Tailwind config with RGB alpha support", () => {
    const tailwindConfig = fs.readFileSync(
      path.resolve(process.cwd(), "apps/web/tailwind.config.ts"),
      "utf8",
    );
    const tokensCss = fs.readFileSync(
      path.resolve(process.cwd(), "packages/ui/src/tokens.css"),
      "utf8",
    );

    for (const token of [
      "sage",
      "sage-soft",
      "ochre",
      "ochre-soft",
      "terracotta",
      "terracotta-soft",
      "bronze",
      "bronze-soft",
    ]) {
      expect(tailwindConfig).toMatch(new RegExp(`(?:"${token}"|\\b${token}):\\s*"rgb\\(var\\(--ps-${token}-rgb\\)`));
    }
    expect(tokensCss).toContain("--ps-sage-rgb");
    expect(tokensCss).toContain("--ps-ochre-rgb");
    expect(tokensCss).toContain("--ps-terracotta-rgb");
  });
});
