import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertHoldAccess,
  buildCancellationPolicySnapshot,
  evaluateCancellationRefund,
  hashSessionToken,
  verifySessionTokenHash,
} from "@privesauna/booking-engine";
import { StubPaymentProvider } from "@privesauna/payments";
import { addDaysToLocalDate, ApiError, EUROPE_AMSTERDAM_TZ } from "@privesauna/shared";
import {
  CANCELLATION_POLICY_SUMMARY,
  formatDurationNl,
  formatUnavailableReasonNl,
} from "../../apps/web/src/lib/storefront-shared";

const REPO_ROOT = path.resolve(__dirname, "../..");

describe("Booking funnel regression guards", () => {
  describe("assertHoldAccess ownership and guest token enforcement", () => {
    const guestToken = "guest_session_token_abc123456789";
    const guestHash = hashSessionToken(guestToken)!;

    it("rejects anonymous caller without token on a guest hold", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: guestHash,
          actorUserId: null,
          sessionToken: null,
        }),
      ).toThrowError(ApiError);
    });

    it("rejects anonymous caller without token on a user-owned hold", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: "user_1",
          holdSessionTokenHash: null,
          actorUserId: null,
          sessionToken: null,
        }),
      ).toThrowError(ApiError);
    });

    it("rejects another authenticated user on a user-owned hold even if session token matches", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: "user_1",
          holdSessionTokenHash: guestHash,
          actorUserId: "user_2",
          sessionToken: guestToken,
        }),
      ).toThrowError(ApiError);
    });

    it("rejects anonymous caller with matching token on a user-owned hold", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: "user_1",
          holdSessionTokenHash: guestHash,
          actorUserId: null,
          sessionToken: guestToken,
        }),
      ).toThrowError(ApiError);
    });

    it("rejects another authenticated user on a guest hold without matching token", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: guestHash,
          actorUserId: "user_2",
          sessionToken: null,
        }),
      ).toThrowError(ApiError);
    });

    it("allows guest who signed in during checkout when presenting matching session token", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: guestHash,
          actorUserId: "user_2",
          sessionToken: guestToken,
        }),
      ).not.toThrow();
    });

    it("allows hold owner and admin override", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: "user_1",
          holdSessionTokenHash: null,
          actorUserId: "user_1",
          sessionToken: null,
        }),
      ).not.toThrow();

      expect(() =>
        assertHoldAccess({
          holdUserId: "user_1",
          holdSessionTokenHash: null,
          actorUserId: "admin_1",
          sessionToken: null,
          isAdmin: true,
        }),
      ).not.toThrow();
    });

    it("rejects unowned legacy holds for non-admin callers unless allowUnowned is explicitly set", () => {
      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: null,
          actorUserId: null,
          sessionToken: null,
        }),
      ).toThrowError(ApiError);

      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: null,
          actorUserId: "user_1",
          sessionToken: guestToken,
        }),
      ).toThrowError(ApiError);

      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: null,
          actorUserId: "admin_1",
          sessionToken: null,
          isAdmin: true,
        }),
      ).not.toThrow();

      expect(() =>
        assertHoldAccess({
          holdUserId: null,
          holdSessionTokenHash: null,
          actorUserId: null,
          sessionToken: null,
          allowUnowned: true,
        }),
      ).not.toThrow();
    });

    it("compares session token hashes in constant time and rejects malformed lengths", () => {
      expect(verifySessionTokenHash(guestToken, guestHash)).toBe(true);
      expect(verifySessionTokenHash(guestToken, "short")).toBe(false);
      expect(verifySessionTokenHash("different_token_1234", guestHash)).toBe(false);
      expect(verifySessionTokenHash(null, guestHash)).toBe(false);
    });
  });

  describe("API route security hardening invariants", () => {
    it("delegates guest booking and payment authz to centralized constant-time RBAC guards", () => {
      const rbacSrc = fs.readFileSync(
        path.join(REPO_ROOT, "apps/web/src/lib/rbac.ts"),
        "utf8",
      );
      expect(rbacSrc).toContain("timingSafeEqualHex(");
      expect(rbacSrc).toContain("booking.customerId === null");
      expect(rbacSrc).toContain("hold.userId === null");

      const files = [
        "apps/web/src/app/api/v1/bookings/[id]/route.ts",
        "apps/web/src/app/api/v1/bookings/[id]/payments/route.ts",
        "apps/web/src/app/api/v1/payments/stub/simulate/route.ts",
      ];
      for (const relPath of files) {
        const src = fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
        expect(src, relPath).toContain("assertSessionOrAuth(");
        expect(src, relPath).toContain("assertBookingRouteAccess(");
        expect(src, relPath).not.toContain("hashSessionToken(");
      }
    });

    it("prevents unauthenticated hold-ID probing and uses configured public base URL for redirects", () => {
      const holdRoute = fs.readFileSync(
        path.join(REPO_ROOT, "apps/web/src/app/api/v1/holds/[holdId]/route.ts"),
        "utf8",
      );
      expect(holdRoute).toContain("assertSessionOrAuth(");
      expect(holdRoute).toContain("assertHoldRouteAccess(");

      const paymentsRoute = fs.readFileSync(
        path.join(REPO_ROOT, "apps/web/src/app/api/v1/bookings/[id]/payments/route.ts"),
        "utf8",
      );
      expect(paymentsRoute).toContain("env.NEXT_PUBLIC_APP_URL");
      expect(paymentsRoute).toContain("buildLocalizedUrl(");
      expect(paymentsRoute).not.toContain("new URL(request.url)");
    });
  });

  describe("Cancellation policy copy & refund snapshot parity", () => {
    it("matches storefront policy descriptions to booking-engine policy thresholds", () => {
      const flexible = buildCancellationPolicySnapshot("FLEXIBLE");
      expect(CANCELLATION_POLICY_SUMMARY.FLEXIBLE!.summary).toContain(
        `${flexible.freeCancelHoursBefore} uur`,
      );
      expect(CANCELLATION_POLICY_SUMMARY.FLEXIBLE!.summary).toContain(
        `${flexible.partialCancelHoursBefore} uur`,
      );

      const moderate = buildCancellationPolicySnapshot("MODERATE");
      expect(CANCELLATION_POLICY_SUMMARY.MODERATE!.summary).toContain(
        `${moderate.freeCancelHoursBefore} uur`,
      );
      expect(CANCELLATION_POLICY_SUMMARY.MODERATE!.summary).toContain(
        `${moderate.partialCancelHoursBefore} uur`,
      );

      const strict = buildCancellationPolicySnapshot("STRICT");
      expect(strict.freeCancelHoursBefore).toBe(168);
      expect(CANCELLATION_POLICY_SUMMARY.STRICT!.summary).toContain("7 dagen");
      expect(CANCELLATION_POLICY_SUMMARY.STRICT!.summary).toContain(
        `${strict.partialCancelHoursBefore} uur`,
      );
    });

    it("falls back to canonical thresholds when stored snapshot omits numeric fields", () => {
      const legacySnapshot = {
        type: "FLEXIBLE",
      } as unknown as ReturnType<typeof buildCancellationPolicySnapshot>;

      const decision = evaluateCancellationRefund({
        policy: legacySnapshot,
        totalCents: 15000,
        guestStartUtc: new Date("2026-12-20T14:00:00Z"),
        cancelledBy: "CUSTOMER",
        now: new Date("2026-12-18T14:00:00Z"), // 48h before start (>= 24h)
      });

      expect(decision.tier).toBe("FULL");
      expect(decision.refundableCents).toBe(15000);
    });
  });

  describe("DST-safe date arithmetic and storefront Dutch formatters", () => {
    it("shifts local dates across Europe/Amsterdam DST spring-forward and fall-back days", () => {
      // 2026-03-29 is 23h spring-forward day; 2026-10-25 is 25h fall-back day
      expect(addDaysToLocalDate("2026-03-29", 1, EUROPE_AMSTERDAM_TZ)).toBe("2026-03-30");
      expect(addDaysToLocalDate("2026-10-25", 1, EUROPE_AMSTERDAM_TZ)).toBe("2026-10-26");
      expect(addDaysToLocalDate("2026-12-31", 1, EUROPE_AMSTERDAM_TZ)).toBe("2027-01-01");
    });

    it("formats Dutch durations cleanly without English decimals or repeating fractions", () => {
      expect(formatDurationNl(45)).toBe("45 min");
      expect(formatDurationNl(90)).toBe("1,5 uur");
      expect(formatDurationNl(120)).toBe("2 uur");
      expect(formatDurationNl(150)).toBe("2,5 uur");
      expect(formatDurationNl(75)).toBe("1 uur 15 min");
    });

    it("translates internal unavailability reason codes into customer-friendly Dutch", () => {
      expect(formatUnavailableReasonNl("CLOSED_ON_DATE")).not.toContain("CLOSED_ON_DATE");
      expect(formatUnavailableReasonNl("CALENDAR_SYNC_UNHEALTHY")).not.toContain(
        "CALENDAR_SYNC_UNHEALTHY",
      );
      expect(formatUnavailableReasonNl("SUITE_INACTIVE")).not.toContain("SUITE_INACTIVE");
      expect(formatUnavailableReasonNl("LOCATION_INACTIVE")).not.toContain("LOCATION_INACTIVE");
    });
  });

  describe("StubPaymentProvider restart hydration", () => {
    it("hydrates a DB-persisted stub payment and allows status transitions without 404", async () => {
      const stub = new StubPaymentProvider();
      stub.hydratePayment({
        id: "tr_stub_restored_1234",
        status: "open",
        amountCents: 11900,
        checkoutUrl: "http://127.0.0.1:3000/boekingen/bk_1?stubPayment=tr_stub_restored_1234",
        metadata: { bookingId: "bk_1", paymentType: "FULL" },
      });

      const updated = stub.setPaymentStatus("tr_stub_restored_1234", "paid", {
        method: "ideal",
      });
      expect(updated.status).toBe("paid");
      expect(updated.amountCents).toBe(11900);
      expect(updated.method).toBe("ideal");

      const fetched = await stub.getPayment("tr_stub_restored_1234");
      expect(fetched.status).toBe("paid");
    });
  });
});
