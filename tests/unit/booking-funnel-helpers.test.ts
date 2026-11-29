import { describe, expect, it } from "vitest";
import {
  buildCancellationPolicySnapshot,
  calculateSuiteQuote,
} from "@privesauna/booking-engine";
import {
  addDaysIso,
  buildBookingIcs,
  buildWeekDateOptions,
  computeBookingReceiptBreakdown,
  escapeIcsText,
  formatDutchDuration,
  formatDutchLongDate,
  getCancellationPolicyWindows,
  getCancellationTiers,
  getNextRadiogroupIndex,
  getUnavailableReasonMessage,
  groupSlotsByDaypart,
  validateCheckoutFields,
} from "../../apps/web/src/lib/booking-funnel-helpers";
import { buildGallerySlides } from "../../apps/web/src/lib/suite-detail-helpers";
import type { PublicLocationDetail } from "../../apps/web/src/lib/storefront-shared";

describe("booking-funnel-helpers", () => {
  describe("formatDutchDuration & formatDutchLongDate", () => {
    it("formats durations cleanly in Dutch", () => {
      expect(formatDutchDuration(45)).toBe("45 min");
      expect(formatDutchDuration(60)).toBe("1 uur");
      expect(formatDutchDuration(90)).toBe("1,5 uur");
      expect(formatDutchDuration(120)).toBe("2 uur");
      expect(formatDutchDuration(150)).toBe("2,5 uur");
      expect(formatDutchDuration(75)).toBe("1 u 15 m");
    });

    it("formats dates in Europe/Amsterdam timezone", () => {
      // 2026-06-15T22:30:00Z is 2026-06-16 00:30 CEST (Tuesday 16 juni 2026 in NL)
      const formatted = formatDutchLongDate(new Date("2026-06-15T22:30:00.000Z"));
      expect(formatted.toLowerCase()).toContain("dinsdag");
      expect(formatted).toContain("16 juni 2026");
    });
  });

  describe("addDaysIso & buildWeekDateOptions", () => {
    it("handles month boundaries cleanly", () => {
      expect(addDaysIso("2026-11-30", 1)).toBe("2026-12-01");
      expect(addDaysIso("2026-02-28", 1)).toBe("2026-03-01");
    });

    it("builds a 7-day Dutch quick-pick strip starting from minDate", () => {
      const options = buildWeekDateOptions("2026-11-29", 7);
      expect(options).toHaveLength(7);
      expect(options[0]).toMatchObject({ isoDate: "2026-11-29", label: "Vandaag" });
      expect(options[1]).toMatchObject({ isoDate: "2026-11-30", label: "Morgen" });
      expect(options[2]).toMatchObject({ isoDate: "2026-12-01", label: "Overmorgen" });
      expect(options[3]?.isoDate).toBe("2026-12-02");
      expect(options[6]?.isoDate).toBe("2026-12-05");
    });
  });

  describe("groupSlotsByDaypart", () => {
    it("groups slots into Ochtend (<12), Middag (12-16), and Avond (>=17)", () => {
      const groups = groupSlotsByDaypart([
        {
          startUtc: "2026-12-01T08:00:00Z",
          endUtc: "2026-12-01T10:00:00Z",
          startLocalTime: "09:00",
          endLocalTime: "11:00",
          durationMins: 120,
        },
        {
          startUtc: "2026-12-01T12:00:00Z",
          endUtc: "2026-12-01T14:00:00Z",
          startLocalTime: "13:00",
          endLocalTime: "15:00",
          durationMins: 120,
        },
        {
          startUtc: "2026-12-01T18:00:00Z",
          endUtc: "2026-12-01T20:00:00Z",
          startLocalTime: "19:00",
          endLocalTime: "21:00",
          durationMins: 120,
        },
      ]);

      expect(groups.map((g) => g.label)).toEqual(["Ochtend", "Middag", "Avond"]);
      expect(groups[0]?.slots).toHaveLength(1);
      expect(groups[1]?.slots).toHaveLength(1);
      expect(groups[2]?.slots).toHaveLength(1);
    });
  });

  describe("cancellation policy alignment with @privesauna/booking-engine", () => {
    it.each(["FLEXIBLE", "MODERATE", "STRICT"] as const)(
      "matches buildCancellationPolicySnapshot exactly for %s",
      (policyType) => {
        const backend = buildCancellationPolicySnapshot(policyType);
        const ui = getCancellationPolicyWindows(policyType);

        expect(ui.freeCancelHoursBefore).toBe(backend.freeCancelHoursBefore);
        expect(ui.partialCancelHoursBefore).toBe(backend.partialCancelHoursBefore);
        expect(ui.partialRefundPercent).toBe(backend.partialRefundPercent);
      },
    );

    it("renders all 3 tiers for FLEXIBLE (24u/6u), MODERATE (48u/24u), and STRICT (7d/48u)", () => {
      const flexible = getCancellationTiers("FLEXIBLE");
      expect(flexible.map((t) => t.window)).toEqual([
        "Tot 24 uur voor aanvang",
        "24 uur – 6 uur vooraf",
        "< 6 uur vooraf",
      ]);

      const moderate = getCancellationTiers("MODERATE");
      expect(moderate.map((t) => t.window)).toEqual([
        "Tot 48 uur voor aanvang",
        "48 uur – 24 uur vooraf",
        "< 24 uur vooraf",
      ]);

      const strict = getCancellationTiers("STRICT");
      expect(strict).toHaveLength(3);
      expect(strict.map((t) => t.window)).toEqual([
        "Tot 7 dagen voor aanvang",
        "7 dagen – 48 uur vooraf",
        "< 48 uur vooraf",
      ]);
      expect(strict[1]?.refund).toBe("50% retour");
    });

    it("supports custom policy overrides matching backend CUSTOM snapshot", () => {
      const custom = {
        freeCancelHoursBefore: 96,
        partialCancelHoursBefore: 12,
        partialRefundPercent: 40,
      };
      const backend = buildCancellationPolicySnapshot("CUSTOM", custom);
      const ui = getCancellationPolicyWindows("CUSTOM", custom);
      expect(ui).toMatchObject({
        freeCancelHoursBefore: backend.freeCancelHoursBefore,
        partialCancelHoursBefore: backend.partialCancelHoursBefore,
        partialRefundPercent: backend.partialRefundPercent,
      });

      const tiers = getCancellationTiers("CUSTOM", custom);
      expect(tiers[0]?.window).toBe("Tot 4 dagen voor aanvang");
      expect(tiers[1]?.refund).toBe("40% retour");
    });
  });

  describe("getUnavailableReasonMessage", () => {
    it("maps every backend AvailabilityUnavailabilityReason to friendly Dutch copy", () => {
      const reasons = [
        "CLOSED_ON_DATE",
        "CALENDAR_SYNC_UNHEALTHY",
        "SUITE_INACTIVE",
        "LOCATION_INACTIVE",
      ] as const;

      for (const code of reasons) {
        const msg = getUnavailableReasonMessage(code);
        expect(msg.length).toBeGreaterThan(20);
        expect(msg).not.toContain(code);
      }
    });

    it("never exposes unknown raw backend enum codes to customers", () => {
      const msg = getUnavailableReasonMessage("FUTURE_INTERNAL_CODE");
      expect(msg).not.toContain("FUTURE_INTERNAL_CODE");
      expect(msg).toContain("niet boekbaar");
    });

    it("preserves already human-readable Dutch error messages", () => {
      expect(getUnavailableReasonMessage("Netwerkfout bij ophalen van live tijdslots.")).toBe(
        "Netwerkfout bij ophalen van live tijdslots.",
      );
    });
  });

  describe("computeBookingReceiptBreakdown", () => {
    const suite = {
      minGuests: 2,
      maxGuests: 6,
      includedGuests: 2,
      basePriceCents: 12_900,
      extraGuestPriceCents: 2_500,
      minDurationMins: 120,
      maxDurationMins: 240,
    };

    it.each([
      { label: "base booking", guestCount: 2, extrasCents: 0, discountCents: 0 },
      { label: "with extra guests & extras", guestCount: 4, extrasCents: 3_500, discountCents: 0 },
      { label: "with extras & discount", guestCount: 3, extrasCents: 2_900, discountCents: 1_500 },
      { label: "with 100% clamping discount", guestCount: 2, extrasCents: 2_000, discountCents: 99_999 },
    ])(
      "keeps VAT-inclusive receipt lines and ex-VAT/VAT split mathematically exact ($label)",
      ({ guestCount, extrasCents, discountCents }) => {
        const quote = calculateSuiteQuote({
          suite,
          durationOptions: [],
          durationMins: 120,
          guestCount,
          extrasCents,
          discountCents,
        });

        const receipt = computeBookingReceiptBreakdown({
          subtotalCents: quote.subtotalCents,
          extrasCents: quote.extrasCents,
          discountCents: quote.discountCents,
          vatCents: quote.vatCents,
          totalCents: quote.totalCents,
        });

        // VAT-inclusive lines add up strictly to totalCents (no double-counting extras or mixing ex-VAT)
        expect(
          receipt.suiteAndGuestsInclVatCents + receipt.extrasCents - receipt.effectiveDiscountCents,
        ).toBe(receipt.totalCents);
        expect(receipt.totalCents).toBe(quote.totalCents);

        // Ex-VAT net + VAT also add up strictly to totalCents
        expect(receipt.netExclVatCents + receipt.vatCents).toBe(receipt.totalCents);

        if (discountCents < quote.baseDurationPriceCents + quote.extraGuestsCents + extrasCents) {
          expect(receipt.suiteAndGuestsInclVatCents).toBe(
            quote.baseDurationPriceCents + quote.extraGuestsCents,
          );
        }
      },
    );
  });

  describe("escapeIcsText & buildBookingIcs", () => {
    it("neutralizes CR, LF, CRLF, and control-character ICS property injection", () => {
      const escaped = escapeIcsText("Ceder Suite\r\nATTENDEE:mailto:evil@example.com\rX-INJ:1;a,b\\c");
      expect(escaped).not.toContain("\r");
      expect(escaped).not.toContain("\n");
      expect(escaped).toBe(
        "Ceder Suite\\nATTENDEE:mailto:evil@example.com\\nX-INJ:1\\;a\\,b\\\\c",
      );
    });

    it("produces valid RFC 5545 output with no injected properties", () => {
      const ics = buildBookingIcs(
        {
          id: "bk_123\r\nSUMMARY:Injected",
          bookingNumber: "ES-2026-0001",
          locationName: "Veluwe\r\nX-EVIL:1",
          locationCity: "Utrecht\rInjected",
          suiteName: "Ceder Suite",
          guestStartUtc: "2026-12-01T14:00:00.000Z",
          guestEndUtc: "2026-12-01T16:00:00.000Z",
          durationMins: 120,
          guestCount: 2,
        },
        new Date("2026-11-29T12:00:00.000Z"),
      );

      const lines = ics.split("\r\n");
      // Every line should start with a valid RFC 5545 keyword from our template — never X-EVIL or injected SUMMARY
      expect(lines.some((l) => l.startsWith("X-EVIL:"))).toBe(false);
      expect(lines.filter((l) => l.startsWith("SUMMARY:"))).toHaveLength(1);
      expect(lines.some((l) => l.startsWith("UID:bk_123SUMMARYInjected@eigensauna.nl"))).toBe(true);
      expect(lines[0]).toBe("BEGIN:VCALENDAR");
      expect(lines[lines.length - 1]).toBe("END:VCALENDAR");
    });
  });

  describe("getNextRadiogroupIndex", () => {
    it("supports wrapping Arrow keys, Home, and End per WAI-ARIA radiogroup spec", () => {
      expect(getNextRadiogroupIndex(0, 3, "ArrowRight")).toBe(1);
      expect(getNextRadiogroupIndex(2, 3, "ArrowRight")).toBe(0);
      expect(getNextRadiogroupIndex(2, 3, "ArrowDown")).toBe(0);
      expect(getNextRadiogroupIndex(0, 3, "ArrowLeft")).toBe(2);
      expect(getNextRadiogroupIndex(0, 3, "ArrowUp")).toBe(2);
      expect(getNextRadiogroupIndex(2, 3, "Home")).toBe(0);
      expect(getNextRadiogroupIndex(0, 3, "End")).toBe(2);
      expect(getNextRadiogroupIndex(1, 3, "Enter")).toBeNull();
      expect(getNextRadiogroupIndex(0, 0, "ArrowRight")).toBeNull();
    });
  });

  describe("buildGallerySlides URL safety", () => {
    it("filters out unsafe gallery, cover, and suite image URLs", () => {
      const location: PublicLocationDetail = {
        id: "loc_safe",
        slug: "veilig-utrecht",
        name: "Veilig Utrecht",
        city: "Utrecht",
        province: "Utrecht",
        postcode: "3511AA",
        addressLine1: "Gracht 1",
        latitude: 52.09,
        longitude: 5.12,
        summary: null,
        description: null,
        directions: null,
        timezone: "Europe/Amsterdam",
        coverImageUrl: "javascript:alert(1)",
        facilities: ["finse_sauna"],
        cancellationPolicyType: "MODERATE",
        depositBps: 0,
        featuredRank: null,
        ratingAvg: 4.9,
        reviewCount: 0,
        minPriceCents: 11_900,
        maxGuests: 2,
        suiteCount: 1,
        availableDate: null,
        availableSlotCount: null,
        earliestSlotTime: null,
        distanceKm: null,
        gallery: [
          { url: "data:text/html,<script>alert(1)</script>", alt: "Unsafe data" },
          { url: "https://cdn.eigensauna.nl/venues/safe.jpg", alt: "Safe CDN" },
          { url: "/uploads/partner/org_1/safe.webp", alt: "Safe upload" },
        ],
        faqs: [],
        suites: [
          {
            id: "suite_1",
            slug: "suite-1",
            name: "Suite 1",
            description: null,
            facilities: ["finse_sauna"],
            coverImageUrl: "vbscript:msgbox(1)",
            minGuests: 2,
            maxGuests: 2,
            includedGuests: 2,
            basePriceCents: 11_900,
            extraGuestPriceCents: 0,
            minDurationMins: 120,
            maxDurationMins: 180,
            cleaningBufferMins: 30,
            durationOptions: [],
          },
        ],
        addonExtras: [],
        reviews: [],
      };

      const slides = buildGallerySlides(location);
      const imageUrls = slides.map((s) => s.imageUrl).filter(Boolean);
      expect(imageUrls).toEqual([
        "https://cdn.eigensauna.nl/venues/safe.jpg",
        "/uploads/partner/org_1/safe.webp",
      ]);
    });
  });

  describe("validateCheckoutFields", () => {
    it("accepts valid guest details with or without optional phone number", () => {
      expect(
        validateCheckoutFields({
          name: "Sanne de Vries",
          email: "sanne@example.nl",
          phone: "",
          acceptedTerms: true,
        }),
      ).toEqual({});

      expect(
        validateCheckoutFields({
          name: "Sanne de Vries",
          email: "sanne@example.nl",
          phone: "+31 6 12345678",
          acceptedTerms: true,
        }),
      ).toEqual({});
    });

    it("flags invalid name, email, phone, and unchecked terms independently", () => {
      expect(
        validateCheckoutFields({
          name: "S",
          email: "not-an-email",
          phone: "1234",
          acceptedTerms: false,
        }),
      ).toEqual({
        name: "required",
        email: "invalid",
        phone: "invalid",
        terms: "required",
      });
    });
  });
});
