import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nlMessages from "../../apps/web/messages/nl.json";
import enMessages from "../../apps/web/messages/en.json";
import deMessages from "../../apps/web/messages/de.json";
import {
  classifyApiError,
  detectPaymentFailure,
  formatPaymentMethodLabel,
  isOfflineOrServerError,
  normalizeVoucherCodeInput,
  resolveBookingActionRetry,
  resolveCheckoutLoadState,
} from "../../apps/web/src/lib/storefront-states";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, p));
    } else {
      keys.push(p);
    }
  }
  return keys.sort();
}

describe("storefront empty, error & loading state helpers", () => {
  it("classifies offline, rate-limited, server, not_found, forbidden, and validation errors", () => {
    expect(classifyApiError({ isOnline: false })).toBe("offline");
    expect(classifyApiError({ error: new TypeError("Failed to fetch"), isOnline: true })).toBe(
      "offline",
    );
    expect(classifyApiError({ error: new Error("Load failed"), isOnline: true })).toBe("offline");
    expect(classifyApiError({ status: 429 })).toBe("rate_limited");
    expect(classifyApiError({ status: 503 })).toBe("server");
    expect(classifyApiError({ status: 404 })).toBe("not_found");
    expect(classifyApiError({ status: 410 })).toBe("not_found");
    expect(classifyApiError({ status: 401 })).toBe("forbidden");
    expect(classifyApiError({ status: 403 })).toBe("forbidden");
    expect(classifyApiError({ status: 400 })).toBe("validation");
    expect(classifyApiError({ status: 409 })).toBe("validation");

    expect(isOfflineOrServerError("offline")).toBe(true);
    expect(isOfflineOrServerError("server")).toBe(true);
    expect(isOfflineOrServerError("rate_limited")).toBe(true);
    expect(isOfflineOrServerError("not_found")).toBe(false);
    expect(isOfflineOrServerError("forbidden")).toBe(false);
    expect(isOfflineOrServerError("validation")).toBe(false);
    expect(isOfflineOrServerError(null)).toBe(false);
  });

  it("routes checkout hold load errors cleanly: 401/403 -> forbidden, 404/410 -> missing, offline/5xx -> api_error", () => {
    expect(resolveCheckoutLoadState(classifyApiError({ status: 401 }))).toBe("forbidden");
    expect(resolveCheckoutLoadState(classifyApiError({ status: 403 }))).toBe("forbidden");
    expect(resolveCheckoutLoadState(classifyApiError({ status: 404 }))).toBe("missing");
    expect(resolveCheckoutLoadState(classifyApiError({ status: 410 }))).toBe("missing");
    expect(resolveCheckoutLoadState(classifyApiError({ status: 500 }))).toBe("api_error");
    expect(resolveCheckoutLoadState(classifyApiError({ status: 429 }))).toBe("api_error");
    expect(resolveCheckoutLoadState(classifyApiError({ isOnline: false }))).toBe("api_error");
    expect(resolveCheckoutLoadState(classifyApiError({ status: 400 }))).toBe("generic_error");
    expect(resolveCheckoutLoadState(null)).toBe("generic_error");
  });

  it("never creates duplicate payments when retrying a failed sandbox simulation or while an open payment exists", () => {
    // Failed sandbox simulation while stub payment is still open -> retries the SAME pending payment
    expect(
      resolveBookingActionRetry({
        failedAction: {
          type: "stub_simulate",
          externalPaymentId: "stub_pay_123",
          outcome: "paid",
        },
        hasOpenPayment: true,
        openStubPaymentId: "stub_pay_123",
        remainingCents: 14500,
        canStartNewPayment: false,
      }),
    ).toEqual({
      mode: "retry_stub_simulate",
      externalPaymentId: "stub_pay_123",
      outcome: "paid",
    });

    // Open payment exists (even if failedAction was start_payment or null) -> reload only, never duplicate
    expect(
      resolveBookingActionRetry({
        failedAction: { type: "start_payment" },
        hasOpenPayment: true,
        openStubPaymentId: "stub_pay_123",
        remainingCents: 14500,
        canStartNewPayment: true,
      }),
    ).toEqual({ mode: "reload_booking" });

    expect(
      resolveBookingActionRetry({
        failedAction: {
          type: "stub_simulate",
          externalPaymentId: "stub_pay_old",
          outcome: "paid",
        },
        hasOpenPayment: true,
        openStubPaymentId: "stub_pay_new",
        remainingCents: 14500,
        canStartNewPayment: false,
      }),
    ).toEqual({ mode: "reload_booking" });

    // No open payment and start_payment failed -> safe to retry starting payment
    expect(
      resolveBookingActionRetry({
        failedAction: { type: "start_payment" },
        hasOpenPayment: false,
        openStubPaymentId: null,
        remainingCents: 14500,
        canStartNewPayment: true,
      }),
    ).toEqual({ mode: "start_payment" });

    // No open payment and nothing remaining -> reload booking
    expect(
      resolveBookingActionRetry({
        failedAction: { type: "start_payment" },
        hasOpenPayment: false,
        openStubPaymentId: null,
        remainingCents: 0,
        canStartNewPayment: false,
      }),
    ).toEqual({ mode: "reload_booking" });
  });

  it("detects failed, canceled, and expired payments without false positives on terminal, NO_SHOW, open, or superseded payments", () => {
    expect(
      detectPaymentFailure({
        status: "CONFIRMED",
        totalCents: 14500,
        amountPaidCents: 14500,
        payments: [{ status: "FAILED", amountCents: 14500, method: "ideal" }],
      }),
    ).toBeNull();

    // NO_SHOW must be excluded even with a historical failed payment
    expect(
      detectPaymentFailure({
        status: "NO_SHOW",
        totalCents: 14500,
        amountPaidCents: 0,
        payments: [{ status: "FAILED", amountCents: 14500, method: "ideal" }],
      }),
    ).toBeNull();

    // Newer PAID attempt supersedes an older FAILED attempt (API desc order)
    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 5000,
        payments: [
          {
            status: "PAID",
            amountCents: 5000,
            method: "ideal",
            createdAt: "2026-05-01T12:05:00.000Z",
          },
          {
            status: "FAILED",
            amountCents: 5000,
            method: "ideal",
            createdAt: "2026-05-01T12:00:00.000Z",
          },
        ],
      }),
    ).toBeNull();

    // Newer PAID attempt supersedes older FAILED attempt even if payments array is passed oldest-first
    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 5000,
        payments: [
          {
            status: "FAILED",
            amountCents: 5000,
            method: "ideal",
            createdAt: "2026-05-01T12:00:00.000Z",
          },
          {
            status: "PAID",
            amountCents: 5000,
            method: "ideal",
            createdAt: "2026-05-01T12:05:00.000Z",
          },
        ],
      }),
    ).toBeNull();

    // Newer PAID without timestamps (relying on API descending order) also supersedes older FAILED
    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 5000,
        payments: [
          { status: "PAID", amountCents: 5000, method: "ideal" },
          { status: "CANCELED", amountCents: 5000, method: "bancontact" },
        ],
      }),
    ).toBeNull();

    // Failed balance payment AFTER an earlier PAID deposit IS still detected
    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 5000,
        payments: [
          {
            status: "FAILED",
            amountCents: 9500,
            method: "creditcard",
            createdAt: "2026-05-01T12:10:00.000Z",
          },
          {
            status: "PAID",
            amountCents: 5000,
            method: "ideal",
            createdAt: "2026-05-01T12:00:00.000Z",
          },
        ],
      }),
    ).toEqual({
      kind: "FAILED",
      method: "creditcard",
      amountCents: 9500,
      bookingExpired: false,
      canRetry: true,
    });

    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 0,
        payments: [
          { status: "OPEN", amountCents: 14500, method: null },
          { status: "FAILED", amountCents: 14500, method: "ideal" },
        ],
      }),
    ).toBeNull();

    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 0,
        payments: [{ status: "FAILED", amountCents: 14500, method: "ideal" }],
      }),
    ).toEqual({
      kind: "FAILED",
      method: "ideal",
      amountCents: 14500,
      bookingExpired: false,
      canRetry: true,
    });

    expect(
      detectPaymentFailure({
        status: "PENDING_PAYMENT",
        totalCents: 14500,
        amountPaidCents: 0,
        payments: [{ status: "CANCELED", amountCents: 14500, method: "bancontact" }],
      }),
    ).toEqual({
      kind: "CANCELED",
      method: "bancontact",
      amountCents: 14500,
      bookingExpired: false,
      canRetry: true,
    });

    expect(
      detectPaymentFailure({
        status: "EXPIRED",
        totalCents: 14500,
        amountPaidCents: 0,
        payments: [{ status: "EXPIRED", amountCents: 14500, method: null }],
      }),
    ).toEqual({
      kind: "EXPIRED",
      method: null,
      amountCents: 14500,
      bookingExpired: true,
      canRetry: false,
    });
  });

  it("normalizes voucher codes and formats payment method labels", () => {
    expect(normalizeVoucherCodeInput("  es-cadeau-ab12-cd34  ")).toBe("ES-CADEAU-AB12-CD34");
    expect(normalizeVoucherCodeInput("es cadeau 1234")).toBe("ESCADEAU1234");
    expect(formatPaymentMethodLabel("ideal")).toBe("iDEAL");
    expect(formatPaymentMethodLabel("bancontact")).toBe("Bancontact");
    expect(formatPaymentMethodLabel("creditcard")).toBe("Creditcard");
    expect(formatPaymentMethodLabel(null)).toBeNull();
  });
});

describe("storefront state translations (nl, en, de) & composition guardrails", () => {
  const requiredNamespaces = [
    "searchNoResults",
    "expiredHold",
    "holdAccess",
    "paymentFailed",
    "notFound",
    "apiError",
    "emptyBookings",
    "voucherNotFound",
    "loading",
  ] as const;

  it("maintains strict 1:1 key parity across nl, en, and de for all states + loading", () => {
    for (const ns of requiredNamespaces) {
      const nlSection = nlMessages.states[ns] as Record<string, unknown>;
      const enSection = enMessages.states[ns] as Record<string, unknown>;
      const deSection = deMessages.states[ns] as Record<string, unknown>;

      const nlKeys = collectKeys(nlSection);
      expect(nlKeys.length).toBeGreaterThanOrEqual(5);
      expect(collectKeys(enSection)).toEqual(nlKeys);
      expect(collectKeys(deSection)).toEqual(nlKeys);

      for (const value of [
        ...Object.values(nlSection),
        ...Object.values(enSection),
        ...Object.values(deSection),
      ]) {
        expect(typeof value).toBe("string");
        expect((value as string).trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("ships one dedicated composition file per state plus route 404, error, and loading boundaries", () => {
    const requiredFiles = [
      "apps/web/src/components/storefront/states/search-no-results-state.tsx",
      "apps/web/src/components/storefront/states/expired-hold-state.tsx",
      "apps/web/src/components/storefront/states/payment-failed-state.tsx",
      "apps/web/src/components/storefront/states/not-found-state.tsx",
      "apps/web/src/components/storefront/states/api-error-state.tsx",
      "apps/web/src/components/storefront/states/empty-bookings-state.tsx",
      "apps/web/src/components/storefront/states/voucher-not-found-state.tsx",
      "apps/web/src/components/storefront/states/loading-skeletons.tsx",
      "apps/web/src/app/[locale]/(storefront)/not-found.tsx",
      "apps/web/src/app/[locale]/not-found.tsx",
      "apps/web/src/app/[locale]/(storefront)/[...rest]/page.tsx",
      "apps/web/src/app/[locale]/(storefront)/error.tsx",
      "apps/web/src/app/[locale]/error.tsx",
      "apps/web/src/app/[locale]/(storefront)/zoeken/loading.tsx",
      "apps/web/src/app/[locale]/(storefront)/sauna/[slug]/loading.tsx",
      "apps/web/src/app/[locale]/(storefront)/boeken/[holdId]/loading.tsx",
      "apps/web/src/app/[locale]/(storefront)/boekingen/[id]/loading.tsx",
      "apps/web/src/app/[locale]/(storefront)/account/loading.tsx",
    ];

    for (const relPath of requiredFiles) {
      const content = readRepoFile(relPath);
      expect(content.length).toBeGreaterThan(40);
      // Quiet-luxury guardrail: no generic SVG illustration spam in state compositions
      expect(content).not.toMatch(/<svg\b/i);
    }
  });

  it("registers wellness semantic colors and border tokens in Tailwind config", () => {
    const tailwindConfig = readRepoFile("apps/web/tailwind.config.ts");
    expect(tailwindConfig).toContain("var(--ps-sage-rgb)");
    expect(tailwindConfig).toContain("var(--ps-ochre-rgb)");
    expect(tailwindConfig).toContain("var(--ps-terracotta-rgb)");
    expect(tailwindConfig).toContain("var(--ps-ochre-border)");
    expect(tailwindConfig).toContain("var(--ps-terracotta-border)");
  });
});
