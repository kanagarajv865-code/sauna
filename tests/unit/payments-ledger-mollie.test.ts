import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_GLOBAL_COMMISSION_BPS,
  MollieProvider,
  StubPaymentProvider,
  computeBookingLedger,
  computeDepositCents,
  computeRefundSplit,
  createPaymentProvider,
  decimalStringToCents,
  renderInvoicePdf,
  resolveCommissionBps,
  type CommissionRuleInput,
} from "@privesauna/payments";
import { ApiError, parseEnv } from "@privesauna/shared";

const at = new Date("2026-12-01T12:00:00.000Z");

describe("commission and deposit math", () => {
  it("rounds deposits half-up in integer cents", () => {
    expect(computeDepositCents(13_000, 2500)).toBe(3_250);
    expect(computeDepositCents(10_001, 2500)).toBe(2_500);
    expect(computeDepositCents(999, 3333)).toBe(333);
    expect(computeDepositCents(13_000, 0)).toBe(0);
    expect(computeDepositCents(13_000, 20_000)).toBe(13_000);
  });

  it("resolves location, then partner, then partner override, then global, then default", () => {
    const rules: CommissionRuleInput[] = [
      { scope: "GLOBAL", partnerOrgId: null, locationId: null, commissionBps: 1500, effectiveFrom: new Date("2026-01-01"), effectiveTo: null },
      { scope: "GLOBAL", partnerOrgId: null, locationId: null, commissionBps: 1300, effectiveFrom: new Date("2026-06-01"), effectiveTo: null },
      { scope: "PARTNER", partnerOrgId: "p1", locationId: null, commissionBps: 1100, effectiveFrom: new Date("2026-01-01"), effectiveTo: null },
      { scope: "LOCATION", partnerOrgId: null, locationId: "l1", commissionBps: 900, effectiveFrom: new Date("2026-01-01"), effectiveTo: new Date("2026-11-01") },
      { scope: "LOCATION", partnerOrgId: null, locationId: "l1", commissionBps: 800, effectiveFrom: new Date("2026-11-01"), effectiveTo: null },
    ];
    expect(resolveCommissionBps({ rules, partnerOrgId: "p1", locationId: "l1", at })).toBe(800);
    expect(resolveCommissionBps({ rules, partnerOrgId: "p1", locationId: "l2", at })).toBe(1100);
    expect(resolveCommissionBps({ rules, partnerOrgId: "p2", locationId: "l3", partnerOverrideBps: 1000, at })).toBe(1000);
    expect(resolveCommissionBps({ rules, partnerOrgId: "p2", locationId: "l3", at })).toBe(1300);
    expect(resolveCommissionBps({ rules: [], partnerOrgId: "p2", locationId: "l3", at })).toBe(DEFAULT_GLOBAL_COMMISSION_BPS);
  });

  it("keeps booking ledger exact: partner net + commission + VAT equals total", () => {
    const ledger = computeBookingLedger({
      subtotalCents: 10_744,
      vatCents: 2_256,
      totalCents: 13_000,
      commissionRateBps: 1500,
    });
    expect(ledger.commissionCents).toBe(1_612);
    expect(ledger.partnerNetCents).toBe(9_132);
    expect(ledger.partnerNetCents + ledger.commissionCents + 2_256).toBe(13_000);
  });

  it("rejects a booking whose subtotal and VAT do not add up", () => {
    expect(() =>
      computeBookingLedger({ subtotalCents: 1_000, vatCents: 210, totalCents: 1_300, commissionRateBps: 1500 }),
    ).toThrow(ApiError);
  });

  it("splits refunds so VAT, commission and partner share reconcile to the refunded amount", () => {
    for (const refundCents of [1, 99, 4_321, 13_000]) {
      const split = computeRefundSplit({
        refundCents,
        totalCents: 13_000,
        vatCents: 2_256,
        commissionRateBps: 1500,
      });
      expect(split.refundVatCents + split.refundSubtotalCents).toBe(refundCents);
      expect(split.refundCommissionCents + split.partnerShareCents).toBe(split.refundSubtotalCents);
    }
    const full = computeRefundSplit({ refundCents: 13_000, totalCents: 13_000, vatCents: 2_256, commissionRateBps: 1500 });
    expect(full.refundVatCents).toBe(2_256);
    expect(full.refundSubtotalCents).toBe(10_744);
    expect(full.partnerShareCents).toBe(9_132);
  });

  it("refuses refunds above the booking total", () => {
    expect(() =>
      computeRefundSplit({ refundCents: 13_001, totalCents: 13_000, vatCents: 2_256, commissionRateBps: 1500 }),
    ).toThrow(ApiError);
  });
});

describe("Mollie provider client", () => {
  function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  it("creates a payment with decimal amount, idempotency key and optional webhook", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(201, {
        id: "tr_abc123",
        status: "open",
        amount: { value: "130.00", currency: "EUR" },
        metadata: { bookingId: "bk_1" },
        expiresAt: "2026-12-01T12:15:00+00:00",
        _links: { checkout: { href: "https://www.mollie.com/checkout/abc" } },
      }),
    );
    const provider = new MollieProvider({ apiKey: "test_key", fetchImpl: fetchImpl as unknown as typeof fetch, baseUrl: "https://api.test/v2" });
    const payment = await provider.createPayment({
      amountCents: 13_000,
      description: "EigenSauna boeking PS-1",
      redirectUrl: "http://localhost:3000/boeken/status/bk_1",
      webhookUrl: null,
      idempotencyKey: "bk_1:key-1",
      metadata: { bookingId: "bk_1" },
    });

    expect(payment.id).toBe("tr_abc123");
    expect(payment.amountCents).toBe(13_000);
    expect(payment.checkoutUrl).toBe("https://www.mollie.com/checkout/abc");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/v2/payments");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test_key");
    expect(headers["Idempotency-Key"]).toBe("bk_1:key-1");
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent.amount).toEqual({ currency: "EUR", value: "130.00" });
    expect(sent).not.toHaveProperty("webhookUrl");
  });

  it("maps provider statuses and parses cent amounts without floating point", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, {
        id: "tr_paid",
        status: "paid",
        amount: { value: "0.07", currency: "EUR" },
        method: "ideal",
        metadata: {},
        paidAt: "2026-12-01T12:01:00+00:00",
      }),
    );
    const provider = new MollieProvider({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch, baseUrl: "https://api.test/v2" });
    const payment = await provider.getPayment("tr_paid");
    expect(payment.status).toBe("paid");
    expect(payment.amountCents).toBe(7);
    expect(payment.method).toBe("ideal");
    expect(payment.paidAt?.toISOString()).toBe("2026-12-01T12:01:00.000Z");
  });

  it("turns provider failures into PAYMENT_PROVIDER_ERROR without leaking the provider body", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(422, { detail: "secret detail" }));
    const provider = new MollieProvider({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch, baseUrl: "https://api.test/v2" });
    const error = await provider.getPayment("tr_x").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("PAYMENT_PROVIDER_ERROR");
    expect(JSON.stringify((error as ApiError).details ?? {})).not.toContain("secret detail");
  });

  it("builds a Mollie provider only when an API key is configured", () => {
    expect(() => createPaymentProvider(parseEnv({ PAYMENTS_PROVIDER: "mollie", MOLLIE_API_KEY: "" }))).toThrow(ApiError);
    const provider = createPaymentProvider(parseEnv({ PAYMENTS_PROVIDER: "mollie", MOLLIE_API_KEY: "test_abc" }));
    expect(provider.provider).toBe("mollie");
  });

  it("rejects malformed 2xx payloads and non-EUR refund currencies cleanly", async () => {
    const emptyFetch = vi.fn(async () => new Response("not-json", { status: 200 }));
    const providerEmpty = new MollieProvider({
      apiKey: "k",
      fetchImpl: emptyFetch as unknown as typeof fetch,
      baseUrl: "https://api.test/v2",
    });
    await expect(providerEmpty.getPayment("tr_bad")).rejects.toMatchObject({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
    });

    const usdRefundFetch = vi.fn(async () =>
      jsonResponse(201, {
        id: "re_usd",
        paymentId: "tr_1",
        status: "refunded",
        amount: { value: "10.00", currency: "USD" },
      }),
    );
    const providerUsd = new MollieProvider({
      apiKey: "k",
      fetchImpl: usdRefundFetch as unknown as typeof fetch,
      baseUrl: "https://api.test/v2",
    });
    await expect(
      providerUsd.createRefund({
        paymentId: "tr_1",
        amountCents: 1000,
        description: "Test refund",
        idempotencyKey: "k1",
      }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
    });

    expect(Object.is(decimalStringToCents("-0.00"), 0)).toBe(true);
    expect(() => decimalStringToCents("99999999999999999999.00")).toThrow(ApiError);
  });
});

describe("StubPaymentProvider resilience", () => {
  it("appends stubPayment safely when redirectUrl already has query parameters", async () => {
    const stub = new StubPaymentProvider();
    const payment = await stub.createPayment({
      amountCents: 10_000,
      description: "Test",
      redirectUrl: "http://localhost:3000/boekingen/bk_1?source=checkout",
      webhookUrl: null,
      idempotencyKey: "bk_1:k1",
      metadata: { bookingId: "bk_1" },
    });
    expect(payment.checkoutUrl).toBe(
      `http://localhost:3000/boekingen/bk_1?source=checkout&stubPayment=${payment.id}`,
    );
  });

  it("prevents mutating terminal payment statuses while keeping same-status calls idempotent", async () => {
    const stub = new StubPaymentProvider();
    const payment = await stub.createPayment({
      amountCents: 10_000,
      description: "Test",
      redirectUrl: "http://localhost:3000/boekingen/bk_1",
      webhookUrl: null,
      idempotencyKey: "bk_1:k2",
      metadata: { bookingId: "bk_1" },
    });
    const paidAt = new Date("2026-12-01T10:00:00.000Z");
    stub.setPaymentStatus(payment.id, "paid", { method: "ideal", paidAt });
    const replayed = stub.setPaymentStatus(payment.id, "paid", { method: "bancontact" });
    expect(replayed.paidAt?.toISOString()).toBe(paidAt.toISOString());
    expect(replayed.method).toBe("ideal");

    expect(() => stub.setPaymentStatus(payment.id, "failed")).toThrow(ApiError);
  });

  it("hydrates persisted stub payments and refunds without overwriting live memory", async () => {
    const stub = new StubPaymentProvider();
    stub.hydratePayment({
      id: "tr_demo_es-demo-1001",
      status: "paid",
      amountCents: 19_400,
      method: "ideal",
      paidAt: new Date("2026-12-01T09:00:00.000Z"),
      refunds: [{ id: "re_existing", status: "pending", amountCents: 5_000, idempotencyKey: "r1" }],
    });

    const fetched = await stub.getPayment("tr_demo_es-demo-1001");
    expect(fetched.status).toBe("paid");
    expect(fetched.amountCents).toBe(19_400);

    await expect(
      stub.createRefund({
        paymentId: "tr_demo_es-demo-1001",
        amountCents: 15_000,
        description: "Too much",
        idempotencyKey: "r2",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    const refund = await stub.createRefund({
      paymentId: "tr_demo_es-demo-1001",
      amountCents: 14_400,
      description: "Remaining",
      idempotencyKey: "r3",
    });
    expect(refund.status).toBe("refunded");
    expect(refund.amountCents).toBe(14_400);
  });
});

describe("invoice PDF", () => {
  it("renders a PDF document for a customer invoice and a credit note", async () => {
    const bytes = await renderInvoicePdf({
      documentType: "CUSTOMER_BOOKING",
      invoiceNumber: "PS-2026-000001",
      issuedAt: at,
      issuerName: "EigenSauna",
      customerName: "Anouk Bakker",
      customerEmail: "anouk@example.nl",
      referenceLabel: "Boeking",
      referenceValue: "PS-2612-0001",
      lines: [
        { description: "Verblijf Suite A", quantity: 1, subtotalCents: 10_744, vatRateBps: 2100, vatCents: 2_256, totalCents: 13_000 },
      ],
      subtotalCents: 10_744,
      vatCents: 2_256,
      totalCents: 13_000,
    });
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");

    const credit = await renderInvoicePdf({
      documentType: "CREDIT_NOTE",
      invoiceNumber: "PS-2026-000002",
      issuedAt: at,
      issuerName: "EigenSauna",
      customerName: "Anouk Bakker",
      customerEmail: "anouk@example.nl",
      referenceLabel: "Boeking",
      referenceValue: "PS-2612-0001",
      lines: [
        { description: "Terugbetaling Suite A", quantity: 1, subtotalCents: 3_000, vatRateBps: 2100, vatCents: 630, totalCents: 3_630 },
      ],
      subtotalCents: 3_000,
      vatCents: 630,
      totalCents: 3_630,
    });
    expect(Buffer.from(credit.subarray(0, 5)).toString()).toBe("%PDF-");
  });
});
