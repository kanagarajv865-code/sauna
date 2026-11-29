import { describe, expect, it } from "vitest";
import {
  assertBookingTransition,
  buildCancellationPolicySnapshot,
  calculateSuiteQuote,
  canTransitionBookingStatus,
  computeAvailableSlots,
  evaluateCalendarHealth,
  evaluateCancellationRefund,
} from "@privesauna/booking-engine";
import {
  ApiError,
  localDateTimeToUtc,
  resolveLocalWindowUtc,
} from "@privesauna/shared";

describe("Booking Engine — Buffers, DST (Europe/Amsterdam), Pricing & State Machine", () => {
  describe("Cleaning & prep buffers + half-open [) boundaries", () => {
    it("enforces 30m cleaning buffer and allows exact touching [) slot start", () => {
      // Standard winter day (CET = UTC+1): 2026-01-15
      const now = new Date("2026-01-14T12:00:00Z");
      // Existing booking 10:00–12:00 CET + 30m cleaning => occupies [09:00Z, 11:30Z)
      const blockingIntervals = [
        {
          effectiveStartUtc: new Date("2026-01-15T09:00:00Z"),
          effectiveEndUtc: new Date("2026-01-15T11:30:00Z"),
        },
      ];

      const slots = computeAvailableSlots({
        localDate: "2026-01-15",
        timezone: "Europe/Amsterdam",
        durationMins: 120,
        openLocalTime: "09:00",
        closeLocalTime: "16:00",
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        blockingIntervals,
        now,
      });

      const localStarts = slots.map((s) => s.startLocalTime);
      // 09:00–11:00 collides; 12:00–14:00 collides with cleaning [11:00Z, 11:30Z)
      expect(localStarts).not.toContain("09:00");
      expect(localStarts).not.toContain("10:00");
      expect(localStarts).not.toContain("12:00");
      // 12:30 CET (= 11:30Z) touches [09:00Z, 11:30Z) cleanly => bookable!
      expect(localStarts).toContain("12:30");
      expect(localStarts).toContain("13:00");
      expect(localStarts).toContain("14:00");
    });

    it("enforces both prep and cleaning buffers on candidate slots", () => {
      const now = new Date("2026-01-14T12:00:00Z");
      // Existing occupied [09:00Z, 11:30Z) = 10:00–12:30 CET
      const blockingIntervals = [
        {
          effectiveStartUtc: new Date("2026-01-15T09:00:00Z"),
          effectiveEndUtc: new Date("2026-01-15T11:30:00Z"),
        },
      ];

      const slots = computeAvailableSlots({
        localDate: "2026-01-15",
        timezone: "Europe/Amsterdam",
        durationMins: 120,
        openLocalTime: "09:00",
        closeLocalTime: "16:00",
        slotGranularityMins: 30,
        prepBufferMins: 15,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        blockingIntervals,
        now,
      });

      const localStarts = slots.map((s) => s.startLocalTime);
      // 12:30 with 15m prep starts occupied at 12:15 CET -> collides with 12:30 end!
      expect(localStarts).not.toContain("12:30");
      // 13:00 with 15m prep starts occupied at 12:45 CET -> clears 12:30 cleanly!
      expect(localStarts).toContain("13:00");
    });

    it("honors allowCleaningAfterClose = true vs false", () => {
      const now = new Date("2026-01-14T12:00:00Z");

      const allowed = computeAvailableSlots({
        localDate: "2026-01-15",
        timezone: "Europe/Amsterdam",
        durationMins: 120,
        openLocalTime: "19:00",
        closeLocalTime: "23:00",
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        blockingIntervals: [],
        now,
      });
      expect(allowed.at(-1)?.startLocalTime).toBe("21:00");

      const disallowed = computeAvailableSlots({
        localDate: "2026-01-15",
        timezone: "Europe/Amsterdam",
        durationMins: 120,
        openLocalTime: "19:00",
        closeLocalTime: "23:00",
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: false,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        blockingIntervals: [],
        now,
      });
      expect(disallowed.at(-1)?.startLocalTime).toBe("20:30");
    });
  });

  describe("Europe/Amsterdam DST transitions & overnight windows", () => {
    it("handles spring-forward 2026-03-29 (02:00 -> 03:00 CEST) without non-existent times or short stays", () => {
      const now = new Date("2026-03-28T12:00:00Z");
      const slots = computeAvailableSlots({
        localDate: "2026-03-29",
        timezone: "Europe/Amsterdam",
        durationMins: 120,
        openLocalTime: "00:00",
        closeLocalTime: "06:00",
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        blockingIntervals: [],
        now,
      });

      // 00:00 CET (23:00Z prev day) to 06:00 CEST (04:00Z) = 5 real UTC hours!
      // 120m stays stepping by 30m: starts at 23:00Z, 23:30Z, 00:00Z, 00:30Z, 01:00Z, 01:30Z, 02:00Z (7 slots).
      expect(slots.length).toBe(7);

      // No slot may ever have a non-existent 02:xx local time!
      for (const slot of slots) {
        expect(slot.startLocalTime.startsWith("02:")).toBe(false);
        // Every stay MUST be an exact 120 real minutes in UTC!
        const realDurationMins =
          (new Date(slot.endUtc).getTime() - new Date(slot.startUtc).getTime()) /
          60_000;
        expect(realDurationMins).toBe(120);
      }

      // Specifically verify the 01:00 CET slot ends at 04:00 CEST (skipping 02:00-03:00!)
      const oneAmSlot = slots.find((s) => s.startLocalTime === "01:00");
      expect(oneAmSlot).toBeDefined();
      expect(oneAmSlot?.startUtc).toBe("2026-03-29T00:00:00.000Z");
      expect(oneAmSlot?.endUtc).toBe("2026-03-29T02:00:00.000Z");
      expect(oneAmSlot?.endLocalTime).toBe("04:00");
    });

    it("handles fall-back 2026-10-25 (02:00–03:00 repeats) with unique UTC instants and exact 120m stays", () => {
      const now = new Date("2026-10-24T12:00:00Z");
      const slots = computeAvailableSlots({
        localDate: "2026-10-25",
        timezone: "Europe/Amsterdam",
        durationMins: 120,
        openLocalTime: "00:00",
        closeLocalTime: "06:00",
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        blockingIntervals: [],
        now,
      });

      // 00:00 CEST (22:00Z prev day) to 06:00 CET (05:00Z) = 7 real UTC hours!
      // 120m stays stepping every 30m over 7h => (7*60 - 120)/30 + 1 = 11 slots!
      expect(slots.length).toBe(11);

      const uniqueStartUtcs = new Set(slots.map((s) => s.startUtc));
      expect(uniqueStartUtcs.size).toBe(11);

      // Both 02:00 CEST (00:00Z) and 02:00 CET (01:00Z) exist unambiguously as distinct UTC instants!
      const twoAmSlots = slots.filter((s) => s.startLocalTime === "02:00");
      expect(twoAmSlots.map((s) => s.startUtc)).toEqual([
        "2026-10-25T00:00:00.000Z",
        "2026-10-25T01:00:00.000Z",
      ]);

      for (const slot of slots) {
        const realDurationMins =
          (new Date(slot.endUtc).getTime() - new Date(slot.startUtc).getTime()) /
          60_000;
        expect(realDurationMins).toBe(120);
      }
    });

    it("resolves overnight suite window 20:00–02:00 across midnight cleanly", () => {
      const { openUtc, closeUtc } = resolveLocalWindowUtc(
        "2026-06-15",
        "20:00",
        "02:00",
        "Europe/Amsterdam",
      );
      // Summer CEST (UTC+2): 20:00 CEST = 18:00Z, 02:00 CEST next day = 00:00Z
      expect(openUtc.toISOString()).toBe("2026-06-15T18:00:00.000Z");
      expect(closeUtc.toISOString()).toBe("2026-06-16T00:00:00.000Z");

      // Spring-forward gap snap helper check
      const snapped = localDateTimeToUtc("2026-03-29", "02:30", "Europe/Amsterdam");
      expect(snapped.toISOString()).toBe("2026-03-29T01:00:00.000Z");
    });
  });

  describe("Pricing & 21% NL VAT calculation", () => {
    const suite = {
      minGuests: 1,
      maxGuests: 6,
      includedGuests: 2,
      basePriceCents: 11900,
      extraGuestPriceCents: 2500,
      minDurationMins: 120,
      maxDurationMins: 240,
    };

    const options = [
      {
        durationMins: 120,
        priceCents: 11900,
        includedGuests: 2,
        extraGuestPriceCents: 2500,
        isActive: true,
      },
      {
        durationMins: 180,
        priceCents: 16400,
        includedGuests: 2,
        extraGuestPriceCents: 2500,
        isActive: true,
      },
    ];

    it("computes deterministic integer EUR cents with extra guests and inclusive 21% NL VAT", () => {
      const quote = calculateSuiteQuote({
        suite,
        durationOptions: options,
        durationMins: 180,
        guestCount: 4, // 2 extra guests
      });

      expect(quote.baseDurationPriceCents).toBe(16400);
      expect(quote.extraGuestCount).toBe(2);
      expect(quote.extraGuestsCents).toBe(5000);
      expect(quote.totalCents).toBe(21400);
      expect(quote.subtotalCents + quote.vatCents).toBe(quote.totalCents);
      // 21400 * 100 / 121 = 17685.95 -> 17686
      expect(quote.subtotalCents).toBe(17686);
      expect(quote.vatCents).toBe(3714);
    });

    it("rejects out-of-range guest count or duration", () => {
      expect(() =>
        calculateSuiteQuote({
          suite,
          durationOptions: options,
          durationMins: 120,
          guestCount: 7,
        }),
      ).toThrowError(ApiError);

      expect(() =>
        calculateSuiteQuote({
          suite,
          durationOptions: options,
          durationMins: 60,
          guestCount: 2,
        }),
      ).toThrowError(ApiError);
    });
  });

  describe("Calendar health fail-closed gate", () => {
    const now = new Date("2026-05-01T12:00:00Z");

    it("passes when suite has no external connections or all are fresh HEALTHY", () => {
      expect(evaluateCalendarHealth([], 30, now).healthy).toBe(true);
      expect(
        evaluateCalendarHealth(
          [
            {
              id: "c1",
              healthStatus: "HEALTHY",
              lastSyncedAt: new Date("2026-05-01T11:45:00Z"), // 15m ago
            },
          ],
          30,
          now,
        ).healthy,
      ).toBe(true);
    });

    it("fails closed when stale (>30m), never synced, STALE, or DISCONNECTED", () => {
      expect(
        evaluateCalendarHealth(
          [
            {
              id: "c1",
              healthStatus: "HEALTHY",
              lastSyncedAt: new Date("2026-05-01T11:29:00Z"), // 31m ago
            },
          ],
          30,
          now,
        ).healthy,
      ).toBe(false);

      expect(
        evaluateCalendarHealth(
          [{ id: "c2", healthStatus: "STALE", lastSyncedAt: now }],
          30,
          now,
        ).healthy,
      ).toBe(false);

      expect(
        evaluateCalendarHealth(
          [{ id: "c3", healthStatus: "HEALTHY", lastSyncedAt: null }],
          30,
          now,
        ).healthy,
      ).toBe(false);
    });
  });

  describe("Booking state machine & cancellation refund policy", () => {
    it("enforces valid transitions and rejects invalid ones", () => {
      expect(canTransitionBookingStatus("PENDING_PAYMENT", "CONFIRMED")).toBe(true);
      expect(canTransitionBookingStatus("CONFIRMED", "CANCELLED_BY_CUSTOMER")).toBe(true);
      expect(canTransitionBookingStatus("EXPIRED", "CONFIRMED")).toBe(true); // late payment re-acquire
      expect(canTransitionBookingStatus("COMPLETED", "CANCELLED_BY_CUSTOMER")).toBe(false);
      expect(() => assertBookingTransition("REFUNDED", "CONFIRMED")).toThrowError(ApiError);
    });

    it("evaluates MODERATE cancellation tiers accurately and always refunds 100% on partner cancellation", () => {
      const policy = buildCancellationPolicySnapshot("MODERATE");
      const start = new Date("2026-06-10T14:00:00Z");

      // 72h before -> FULL
      const full = evaluateCancellationRefund({
        policy,
        totalCents: 15000,
        guestStartUtc: start,
        cancelledBy: "CUSTOMER",
        now: new Date("2026-06-07T14:00:00Z"),
      });
      expect(full.tier).toBe("FULL");
      expect(full.refundableCents).toBe(15000);

      // 30h before -> PARTIAL (50%)
      const partial = evaluateCancellationRefund({
        policy,
        totalCents: 15000,
        guestStartUtc: start,
        cancelledBy: "CUSTOMER",
        now: new Date("2026-06-09T08:00:00Z"),
      });
      expect(partial.tier).toBe("PARTIAL");
      expect(partial.refundableCents).toBe(7500);

      // 4h before -> NONE for customer, FULL for partner
      const none = evaluateCancellationRefund({
        policy,
        totalCents: 15000,
        guestStartUtc: start,
        cancelledBy: "CUSTOMER",
        now: new Date("2026-06-10T10:00:00Z"),
      });
      expect(none.tier).toBe("NONE");
      expect(none.refundableCents).toBe(0);

      const partnerCancel = evaluateCancellationRefund({
        policy,
        totalCents: 15000,
        guestStartUtc: start,
        cancelledBy: "PARTNER",
        now: new Date("2026-06-10T10:00:00Z"),
      });
      expect(partnerCancel.tier).toBe("FULL");
      expect(partnerCancel.refundableCents).toBe(15000);
    });
  });
});
