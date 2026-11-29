import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildReferralShareUrl,
  canCancelCustomerBooking,
  canRescheduleCustomerBooking,
  formatBookingDateRangeAmsterdam,
  formatDurationDutch,
  formatGuestCountDutch,
  getBookingStatusMeta,
  getDefaultRescheduleDate,
  getFirstName,
  getRemainingCents,
  partitionCustomerBookings,
} from "../../apps/web/src/lib/account-helpers";

describe("Account dashboard helpers", () => {
  const now = new Date("2026-12-01T12:00:00.000Z");

  it("enforces future-only cancel eligibility and CONFIRMED-only reschedule eligibility", () => {
    const futureStart = "2026-12-05T14:00:00.000Z";
    const pastStart = "2026-11-30T14:00:00.000Z";

    expect(canCancelCustomerBooking("CONFIRMED", futureStart, now)).toBe(true);
    expect(canCancelCustomerBooking("PENDING_PAYMENT", futureStart, now)).toBe(true);
    expect(canCancelCustomerBooking("CONFIRMED", pastStart, now)).toBe(false);
    expect(canCancelCustomerBooking("PENDING_PAYMENT", pastStart, now)).toBe(false);
    expect(canCancelCustomerBooking("COMPLETED", futureStart, now)).toBe(false);
    expect(canCancelCustomerBooking("CANCELLED_BY_CUSTOMER", futureStart, now)).toBe(false);

    expect(canRescheduleCustomerBooking("CONFIRMED", futureStart, now)).toBe(true);
    expect(canRescheduleCustomerBooking("PENDING_PAYMENT", futureStart, now)).toBe(false);
    expect(canRescheduleCustomerBooking("CONFIRMED", pastStart, now)).toBe(false);
    expect(canRescheduleCustomerBooking("COMPLETED", futureStart, now)).toBe(false);
  });

  it("partitions bookings into upcoming (soonest first) and past (newest first)", () => {
    const bookings = [
      {
        id: "upcoming-later",
        status: "CONFIRMED",
        guestStartUtc: "2026-12-10T18:00:00.000Z",
        guestEndUtc: "2026-12-10T20:00:00.000Z",
      },
      {
        id: "upcoming-sooner",
        status: "PENDING_PAYMENT",
        guestStartUtc: "2026-12-03T13:00:00.000Z",
        guestEndUtc: "2026-12-03T15:30:00.000Z",
      },
      {
        id: "cancelled-future",
        status: "CANCELLED_BY_CUSTOMER",
        guestStartUtc: "2026-12-08T10:00:00.000Z",
        guestEndUtc: "2026-12-08T12:00:00.000Z",
      },
      {
        id: "past-older",
        status: "COMPLETED",
        guestStartUtc: "2026-11-02T10:00:00.000Z",
        guestEndUtc: "2026-11-02T12:00:00.000Z",
      },
      {
        id: "past-unmarked-confirmed",
        status: "CONFIRMED",
        guestStartUtc: "2026-11-28T10:00:00.000Z",
        guestEndUtc: "2026-11-28T12:00:00.000Z",
      },
    ];

    const { upcoming, past } = partitionCustomerBookings(bookings, now);
    expect(upcoming.map((b) => b.id)).toEqual(["upcoming-sooner", "upcoming-later"]);
    expect(past.map((b) => b.id)).toEqual([
      "cancelled-future",
      "past-unmarked-confirmed",
      "past-older",
    ]);
  });

  it("maps booking statuses to Dutch labels and quiet-luxury tones", () => {
    expect(getBookingStatusMeta("CONFIRMED")).toMatchObject({
      label: "Bevestigd",
      tone: "sage",
    });
    expect(getBookingStatusMeta("PENDING_PAYMENT")).toMatchObject({
      label: "Wacht op betaling",
      tone: "ochre",
    });
    expect(getBookingStatusMeta("CANCELLED_BY_CUSTOMER")).toMatchObject({
      label: "Geannuleerd door jou",
      tone: "sand",
    });
    expect(getBookingStatusMeta("EXPIRED")).toMatchObject({
      label: "Verlopen",
      tone: "terracotta",
    });
    expect(getBookingStatusMeta("UNKNOWN_STATUS")).toMatchObject({
      label: "UNKNOWN_STATUS",
      tone: "sand",
    });
  });

  it("formats Dutch durations, guest counts, Amsterdam ranges, and referral links", () => {
    expect(formatDurationDutch(45)).toBe("45 min");
    expect(formatDurationDutch(90)).toBe("1,5 uur");
    expect(formatDurationDutch(120)).toBe("2 uur");
    expect(formatDurationDutch(150)).toBe("2,5 uur");
    expect(formatDurationDutch(135)).toBe("2 uur 15 min");

    expect(formatGuestCountDutch(1)).toBe("1 gast");
    expect(formatGuestCountDutch(2)).toBe("2 gasten");

    // Winter (CET = UTC+1)
    const winter = formatBookingDateRangeAmsterdam(
      "2026-12-04T13:00:00.000Z",
      "2026-12-04T15:30:00.000Z",
    );
    expect(winter.timeRange).toBe("14:00 – 16:30");

    // Summer (CEST = UTC+2)
    const summer = formatBookingDateRangeAmsterdam(
      "2026-07-04T13:00:00.000Z",
      "2026-07-04T15:00:00.000Z",
    );
    expect(summer.timeRange).toBe("15:00 – 17:00");

    expect(getFirstName("Sophie van Dijk")).toBe("Sophie");
    expect(getFirstName("  ")).toBe("gast");
    expect(getRemainingCents(12500, 4000)).toBe(8500);
    expect(getRemainingCents(12500, 15000)).toBe(0);

    expect(getDefaultRescheduleDate("2026-12-05T14:00:00.000Z", now)).toBe("2026-12-05");
    expect(getDefaultRescheduleDate("2026-11-20T14:00:00.000Z", now)).toBe("2026-12-01");

    expect(buildReferralShareUrl("https://eigensauna.nl/", "sanne-ab12")).toBe(
      "https://eigensauna.nl/zoeken?ref=SANNE-AB12",
    );
  });

  it("exposes all semantic status color tokens in Tailwind config", () => {
    const configPath = path.resolve(process.cwd(), "apps/web/tailwind.config.ts");
    const source = fs.readFileSync(configPath, "utf8");
    for (const token of [
      "sage",
      "sage-soft",
      "ochre",
      "ochre-soft",
      "terracotta",
      "terracotta-soft",
    ]) {
      expect(source).toContain(token);
    }
  });
});
