import { describe, expect, it } from "vitest";
import { buildCancellationPolicySnapshot } from "@privesauna/booking-engine";
import {
  buildAllInPricingSummary,
  buildCancellationTimeline,
  classifyCheckoutError,
  getCancellationPolicyRule,
  getHoldCountdownState,
} from "../../apps/web/src/lib/checkout-trust";

describe("checkout trust cancellation timeline", () => {
  it("stays in exact parity with booking-engine cancellation policy hours and percentages", () => {
    for (const type of ["FLEXIBLE", "MODERATE", "STRICT", "CUSTOM"] as const) {
      const engineRule = buildCancellationPolicySnapshot(type);
      const uiRule = getCancellationPolicyRule(type);

      expect(uiRule.freeCancelHoursBefore).toBe(engineRule.freeCancelHoursBefore);
      expect(uiRule.partialCancelHoursBefore).toBe(engineRule.partialCancelHoursBefore);
      expect(uiRule.partialRefundPercent).toBe(engineRule.partialRefundPercent);
    }

    const customJson = {
      freeCancelHoursBefore: 96,
      partialCancelHoursBefore: 36,
      partialRefundPercent: 75,
    };
    const engineCustom = buildCancellationPolicySnapshot("CUSTOM", customJson);
    const uiCustom = getCancellationPolicyRule("CUSTOM", customJson);
    expect(uiCustom.freeCancelHoursBefore).toBe(engineCustom.freeCancelHoursBefore);
    expect(uiCustom.partialCancelHoursBefore).toBe(engineCustom.partialCancelHoursBefore);
    expect(uiCustom.partialRefundPercent).toBe(engineCustom.partialRefundPercent);
  });

  it("computes FULL, PARTIAL, and NONE active tiers accurately relative to arrival", () => {
    // 2026-12-10 14:00 CET = 13:00 UTC
    const guestStartUtc = new Date("2026-12-10T13:00:00.000Z");

    const farFuture = buildCancellationTimeline({
      policyType: "MODERATE",
      guestStartUtc,
      now: new Date("2026-12-07T12:00:00.000Z"), // 73h before -> FULL (>= 48h)
      locale: "nl",
    });
    expect(farFuture.currentTier).toBe("FULL");
    expect(farFuture.milestones.map((m) => m.status)).toEqual([
      "active",
      "upcoming",
      "upcoming",
    ]);
    expect(farFuture.freeUntilUtc.toISOString()).toBe("2026-12-08T13:00:00.000Z");
    expect(farFuture.partialUntilUtc.toISOString()).toBe("2026-12-09T13:00:00.000Z");
    expect(farFuture.freeUntilLabel).toContain("14:00");

    const partialWindow = buildCancellationTimeline({
      policyType: "MODERATE",
      guestStartUtc,
      now: new Date("2026-12-09T01:00:00.000Z"), // 36h before -> PARTIAL (24..48h)
      locale: "en",
    });
    expect(partialWindow.currentTier).toBe("PARTIAL");
    expect(partialWindow.milestones.map((m) => m.status)).toEqual([
      "passed",
      "active",
      "upcoming",
    ]);

    const lastMinute = buildCancellationTimeline({
      policyType: "MODERATE",
      guestStartUtc,
      now: new Date("2026-12-10T07:00:00.000Z"), // 6h before -> NONE (< 24h)
      locale: "de",
    });
    expect(lastMinute.currentTier).toBe("NONE");
    expect(lastMinute.milestones.map((m) => m.status)).toEqual([
      "passed",
      "passed",
      "active",
    ]);
  });
});

describe("checkout hold countdown UX state", () => {
  it("classifies calm, soon, urgent, and expired phases with non-spammy SR milestones", () => {
    const calm = getHoldCountdownState(600, 720);
    expect(calm.phase).toBe("calm");
    expect(calm.formatted).toBe("10:00");
    expect(calm.progressPercent).toBe(83);
    expect(calm.announcementMilestone).toBeNull();

    const fiveMin = getHoldCountdownState(300, 720);
    expect(fiveMin.phase).toBe("calm");
    expect(fiveMin.announcementMilestone).toBe(300);

    const soon = getHoldCountdownState(120, 720);
    expect(soon.phase).toBe("soon");
    expect(soon.formatted).toBe("02:00");
    expect(soon.announcementMilestone).toBe(120);

    const urgent = getHoldCountdownState(45, 720);
    expect(urgent.phase).toBe("urgent");
    expect(urgent.formatted).toBe("00:45");
    expect(urgent.announcementMilestone).toBeNull();

    const expired = getHoldCountdownState(-5, 720);
    expect(expired.phase).toBe("expired");
    expect(expired.formatted).toBe("00:00");
    expect(expired.progressPercent).toBe(0);
    expect(expired.announcementMilestone).toBe(0);
  });
});

describe("all-in pricing summary", () => {
  it("always guarantees zero booking fees, includes 21% VAT, and splits deposit cleanly", () => {
    const summary = buildAllInPricingSummary({
      pricing: {
        baseDurationPriceCents: 14_900,
        extraGuestsCents: 2_500,
        extrasCents: 1_500,
        discountCents: 1_000,
      },
      totalCents: 17_900,
      depositBps: 2500,
    });

    expect(summary.bookingFeeCents).toBe(0);
    expect(summary.vatCents).toBe(Math.round((17_900 * 21) / 121));
    expect(summary.depositDueCents).toBe(4_475);
    expect(summary.remainingBalanceCents).toBe(13_425);
    expect(summary.depositDueCents + summary.remainingBalanceCents).toBe(
      summary.totalCents,
    );
  });
});

describe("checkout error recovery classifier", () => {
  it("maps HTTP status codes and server error codes to structured recovery actions", () => {
    expect(
      classifyCheckoutError({ status: 410, code: "HOLD_EXPIRED", stage: "booking" }),
    ).toMatchObject({
      kind: "hold_expired",
      noChargeReassurance: true,
      primaryAction: "choose_slot",
    });

    expect(
      classifyCheckoutError({ status: 409, code: "CONFLICT", stage: "booking" }),
    ).toMatchObject({
      kind: "slot_unavailable",
      noChargeReassurance: true,
      primaryAction: "choose_slot",
    });

    expect(
      classifyCheckoutError({ status: 403, code: "FORBIDDEN", stage: "load" }),
    ).toMatchObject({
      kind: "session_access",
      noChargeReassurance: true,
      primaryAction: "sign_in",
    });

    expect(
      classifyCheckoutError({ status: 429, code: "RATE_LIMITED", stage: "booking" }),
    ).toMatchObject({
      kind: "rate_limited",
      noChargeReassurance: true,
      primaryAction: "retry",
    });

    expect(
      classifyCheckoutError({ status: 502, stage: "payment" }),
    ).toMatchObject({
      kind: "payment_provider",
      noChargeReassurance: true,
      primaryAction: "retry",
    });

    expect(
      classifyCheckoutError({ message: "TypeError: Failed to fetch", stage: "booking" }),
    ).toMatchObject({
      kind: "network",
      noChargeReassurance: true,
      primaryAction: "retry",
    });

    expect(
      classifyCheckoutError({ status: 503, stage: "load" }),
    ).toMatchObject({
      kind: "generic",
      noChargeReassurance: true,
      primaryAction: "retry",
    });
  });

  it("classifies post-payment /boekingen/[id] load errors accurately without false no-charge claims", () => {
    for (const status of [500, 502, 503] as const) {
      expect(
        classifyCheckoutError({
          status,
          message: "Internal Server Error",
          stage: "booking_status",
        }),
      ).toMatchObject({
        kind: "booking_load_failed",
        noChargeReassurance: false,
        postPaymentReassurance: true,
        primaryAction: "retry",
      });
    }

    expect(
      classifyCheckoutError({
        message: "TypeError: Failed to fetch",
        stage: "booking_status",
      }),
    ).toMatchObject({
      kind: "network",
      noChargeReassurance: false,
      postPaymentReassurance: true,
      primaryAction: "retry",
    });

    expect(
      classifyCheckoutError({
        status: 429,
        code: "RATE_LIMITED",
        stage: "booking_status",
      }),
    ).toMatchObject({
      kind: "rate_limited",
      noChargeReassurance: false,
      postPaymentReassurance: true,
      primaryAction: "retry",
    });

    expect(
      classifyCheckoutError({
        status: 403,
        code: "FORBIDDEN",
        stage: "booking_status",
      }),
    ).toMatchObject({
      kind: "booking_access",
      noChargeReassurance: false,
      postPaymentReassurance: true,
      primaryAction: "sign_in",
    });

    expect(
      classifyCheckoutError({
        status: 404,
        code: "NOT_FOUND",
        stage: "booking_status",
      }),
    ).toMatchObject({
      kind: "booking_not_found",
      noChargeReassurance: false,
      postPaymentReassurance: true,
      primaryAction: "browse",
    });
  });
});
