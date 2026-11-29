import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@privesauna/db";
import {
  StubPaymentProvider,
  createBookingCheckout,
  reconcileProviderPayment,
  reconcileStalePayments,
  refreshRefundStatus,
  refundBookingPayment,
  type ObjectStorageWriter,
  type PaymentProvider,
} from "@privesauna/payments";
import { ApiError } from "@privesauna/shared";

interface BookingRow {
  id: string;
  bookingNumber: string;
  partnerOrgId: string;
  locationId: string;
  suiteId: string;
  customerName: string;
  customerEmail: string;
  status: string;
  durationMins: number;
  guestCount: number;
  guestEndUtc: Date;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  depositDueCents: number;
  amountPaidCents: number;
  commissionRateBps: number;
  commissionCents: number;
  partnerNetCents: number;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentRow {
  id: string;
  bookingId: string;
  provider: string;
  externalPaymentId: string;
  paymentType: "FULL" | "DEPOSIT" | "BALANCE";
  status: "OPEN" | "PENDING" | "PAID" | "FAILED" | "CANCELED" | "EXPIRED";
  amountCents: number;
  currency: string;
  method: string | null;
  idempotencyKey: string;
  checkoutUrl: string | null;
  paidAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RefundRow {
  id: string;
  paymentId: string;
  bookingId: string;
  externalRefundId: string | null;
  amountCents: number;
  reason: string;
  status: "PENDING" | "REFUNDED" | "FAILED";
  initiatedByUserId: string | null;
  idempotencyKey: string;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PayoutLineRow {
  id: string;
  payoutId: string | null;
  partnerOrgId: string;
  bookingId: string;
  refundId: string | null;
  lineType: "BOOKING_NET" | "REFUND_ADJUSTMENT";
  grossCents: number;
  commissionCents: number;
  refundCents: number;
  netCents: number;
  eligibleAt: Date;
  createdAt: Date;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  invoiceType: "CUSTOMER_BOOKING" | "CREDIT_NOTE";
  bookingId: string | null;
  refundId: string | null;
  partnerOrgId: string | null;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  vatBreakdownJson: unknown;
  pdfStorageKey: string | null;
  issuedAt: Date;
  createdAt: Date;
}

function createFakeFinanceDb(initial: {
  bookings: BookingRow[];
  payments: PaymentRow[];
  refunds?: RefundRow[];
  payoutLineItems?: PayoutLineRow[];
  invoices?: InvoiceRow[];
}) {
  const bookings = new Map(initial.bookings.map((b) => [b.id, { ...b }]));
  const payments = new Map(initial.payments.map((p) => [p.id, { ...p }]));
  const refunds = new Map((initial.refunds ?? []).map((r) => [r.id, { ...r }]));
  const payoutLineItems: PayoutLineRow[] = [...(initial.payoutLineItems ?? [])];
  const invoices: InvoiceRow[] = [...(initial.invoices ?? [])];
  const webhookEvents: Array<{ id: string; outcome?: string | null; observedStatus?: string | null }> = [];
  let seq = 0;

  const hydratePayment = (p: PaymentRow) => ({
    ...p,
    refunds: [...refunds.values()].filter((r) => r.paymentId === p.id),
  });

  const client = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(client),
    $queryRaw: async () => {
      seq += 1;
      return [{ last_number: seq }];
    },
    booking: {
      findUnique: async ({ where, include }: { where: { id: string }; include?: Record<string, unknown> }) => {
        const row = bookings.get(where.id);
        if (!row) return null;
        if (!include) return { ...row };
        const bookingPayments = [...payments.values()]
          .filter((p) => p.bookingId === row.id)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map(hydratePayment);
        const paymentsSpec = include.payments as { where?: { status?: string } } | boolean | undefined;
        const filteredPayments =
          typeof paymentsSpec === "object" && paymentsSpec?.where?.status
            ? bookingPayments.filter((p) => p.status === paymentsSpec.where?.status)
            : bookingPayments;
        return {
          ...row,
          suite: { id: row.suiteId, name: "Nordic Suite", location: { id: row.locationId, depositBps: 0 } },
          payments: filteredPayments,
        };
      },
      findUniqueOrThrow: async ({ where, include }: { where: { id: string }; include?: Record<string, unknown> }) => {
        const found = await client.booking.findUnique({ where, include });
        if (!found) throw new Error(`Booking ${where.id} not found`);
        return found;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const row = bookings.get(where.id);
        if (!row) throw new Error(`Booking ${where.id} not found`);
        const amountOp = data.amountPaidCents as { decrement?: number; increment?: number } | number | undefined;
        if (typeof amountOp === "object" && amountOp !== null) {
          if (amountOp.decrement) row.amountPaidCents -= amountOp.decrement;
          if (amountOp.increment) row.amountPaidCents += amountOp.increment;
        } else if (typeof amountOp === "number") {
          row.amountPaidCents = amountOp;
        }
        if (typeof data.status === "string") row.status = data.status;
        if (typeof data.depositDueCents === "number") row.depositDueCents = data.depositDueCents;
        if (data.updatedAt instanceof Date) row.updatedAt = data.updatedAt;
        return { ...row };
      },
    },
    bookingStatusHistory: {
      create: async () => ({ id: `hist_${++seq}` }),
    },
    paymentWebhookEvent: {
      create: async () => {
        const ev = { id: `wh_${++seq}`, outcome: null, observedStatus: null };
        webhookEvents.push(ev);
        return ev;
      },
      update: async ({ where, data }: { where: { id: string }; data: { outcome?: string | null; observedStatus?: string | null } }) => {
        const ev = webhookEvents.find((e) => e.id === where.id);
        if (ev) {
          ev.outcome = data.outcome ?? null;
          ev.observedStatus = data.observedStatus ?? null;
        }
        return ev;
      },
    },
    payment: {
      findUnique: async ({ where }: { where: { externalPaymentId?: string; id?: string } }) => {
        const found = [...payments.values()].find(
          (p) =>
            (where.externalPaymentId && p.externalPaymentId === where.externalPaymentId) ||
            (where.id && p.id === where.id),
        );
        return found ? hydratePayment(found) : null;
      },
      findMany: async ({
        where,
      }: {
        where?: { provider?: string; status?: { in?: string[] }; createdAt?: { lt?: Date } };
      }) => {
        return [...payments.values()]
          .filter((p) => {
            if (where?.provider && p.provider !== where.provider) return false;
            if (where?.status?.in && !where.status.in.includes(p.status)) return false;
            if (where?.createdAt?.lt && !(p.createdAt.getTime() < where.createdAt.lt.getTime())) return false;
            return true;
          })
          .map((p) => ({ externalPaymentId: p.externalPaymentId }));
      },
    },
    refund: {
      findMany: async ({
        where,
      }: {
        where: { idempotencyKey?: { startsWith: string } };
      }) => {
        return [...refunds.values()]
          .filter((r) => !where.idempotencyKey || r.idempotencyKey.startsWith(where.idempotencyKey.startsWith))
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((r) => ({
            ...r,
            payment: hydratePayment(payments.get(r.paymentId)!),
          }));
      },
      findUnique: async ({ where }: { where: { idempotencyKey?: string; id?: string } }) => {
        const found = [...refunds.values()].find(
          (r) =>
            (where.idempotencyKey && r.idempotencyKey === where.idempotencyKey) ||
            (where.id && r.id === where.id),
        );
        return found ? { ...found } : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = refunds.get(where.id);
        if (!found) throw new Error(`Refund ${where.id} not found`);
        return {
          ...found,
          payment: hydratePayment(payments.get(found.paymentId)!),
        };
      },
      create: async ({ data }: { data: Omit<RefundRow, "id" | "externalRefundId" | "processedAt"> }) => {
        const id = `ref_${++seq}`;
        const row: RefundRow = {
          id,
          externalRefundId: null,
          processedAt: null,
          ...data,
        };
        refunds.set(id, row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<RefundRow> }) => {
        const row = refunds.get(where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; externalRefundId?: null; status?: string };
        data: Partial<RefundRow>;
      }) => {
        const row = refunds.get(where.id);
        if (!row) return { count: 0 };
        if (where.externalRefundId === null && row.externalRefundId !== null) return { count: 0 };
        if (where.status && row.status !== where.status) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    payoutLineItem: {
      findFirst: async ({ where }: { where: { bookingId: string; lineType: string } }) => {
        const found = payoutLineItems.find(
          (l) => l.bookingId === where.bookingId && l.lineType === where.lineType,
        );
        return found ? { ...found } : null;
      },
      findMany: async ({ where }: { where: { bookingId: string; lineType: string } }) => {
        return payoutLineItems
          .filter((l) => l.bookingId === where.bookingId && l.lineType === where.lineType)
          .map((l) => ({ ...l }));
      },
      create: async ({ data }: { data: Omit<PayoutLineRow, "id" | "payoutId"> }) => {
        const row: PayoutLineRow = { id: `pli_${++seq}`, payoutId: null, ...data };
        payoutLineItems.push(row);
        return { ...row };
      },
      deleteMany: async ({
        where,
      }: {
        where: { refundId: string; payoutId: null; lineType: string };
      }) => {
        let count = 0;
        for (let i = payoutLineItems.length - 1; i >= 0; i -= 1) {
          const item = payoutLineItems[i]!;
          if (
            item.refundId === where.refundId &&
            item.payoutId === null &&
            item.lineType === where.lineType
          ) {
            payoutLineItems.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
    invoice: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }: { data: Omit<InvoiceRow, "id" | "pdfStorageKey"> }) => {
        const row: InvoiceRow = { id: `inv_${++seq}`, pdfStorageKey: null, ...data };
        invoices.push(row);
        return { ...row };
      },
    },
  };

  return {
    client: client as unknown as PrismaClient,
    bookings,
    payments,
    refunds,
    payoutLineItems,
    invoices,
  };
}

const noopStorage: ObjectStorageWriter = {
  putObject: async () => undefined,
};

const NOW = new Date("2026-12-01T12:00:00.000Z");

function makeBooking(overrides: Partial<BookingRow> = {}): BookingRow {
  return {
    id: "bk_1",
    bookingNumber: "ES-DEMO-1001",
    partnerOrgId: "org_1",
    locationId: "loc_1",
    suiteId: "suite_1",
    customerName: "Synthetic Demo Klant",
    customerEmail: "klant@example.local",
    status: "CONFIRMED",
    durationMins: 120,
    guestCount: 2,
    guestEndUtc: new Date("2026-12-02T14:00:00.000Z"),
    subtotalCents: 10_744,
    vatCents: 2_256,
    totalCents: 13_000,
    depositDueCents: 0,
    amountPaidCents: 13_000,
    commissionRateBps: 1500,
    commissionCents: 1_612,
    partnerNetCents: 9_132,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("Stub hydration, refund idempotency, ledger rounding, and provider isolation", () => {
  it("hydrates seeded or post-restart stub payments so refunds succeed on a fresh StubPaymentProvider", async () => {
    const db = createFakeFinanceDb({
      bookings: [makeBooking({ status: "CANCELLED_BY_CUSTOMER" })],
      payments: [
        {
          id: "pay_seed_1",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_demo_es-demo-1001",
          paymentType: "FULL",
          status: "PAID",
          amountCents: 13_000,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "seed_pay_ES-DEMO-1001",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      payoutLineItems: [
        {
          id: "pli_net_1",
          payoutId: null,
          partnerOrgId: "org_1",
          bookingId: "bk_1",
          refundId: null,
          lineType: "BOOKING_NET",
          grossCents: 10_744,
          commissionCents: 1_612,
          refundCents: 0,
          netCents: 9_132,
          eligibleAt: NOW,
          createdAt: NOW,
        },
      ],
    });

    const freshStub = new StubPaymentProvider();
    const res = await refundBookingPayment({
      bookingId: "bk_1",
      reason: "Annulering door klant",
      idempotencyKey: "cancel:bk_1",
      initiatedByUserId: "user_1",
      provider: freshStub,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });

    expect(res.refundedCents).toBe(13_000);
    expect(res.bookingStatus).toBe("REFUNDED");
    expect(db.bookings.get("bk_1")?.amountPaidCents).toBe(0);
  });

  it("replays full refunds idempotently even after amountPaidCents reaches zero", async () => {
    const db = createFakeFinanceDb({
      bookings: [makeBooking({ status: "CANCELLED_BY_ADMIN" })],
      payments: [
        {
          id: "pay_1",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_stub_full_1",
          paymentType: "FULL",
          status: "PAID",
          amountCents: 13_000,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:co1",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    });
    const stub = new StubPaymentProvider();

    const first = await refundBookingPayment({
      bookingId: "bk_1",
      reason: "Full cancel",
      idempotencyKey: "full-retry-key",
      initiatedByUserId: "admin_1",
      provider: stub,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });
    expect(first.refundedCents).toBe(13_000);
    expect(db.bookings.get("bk_1")?.amountPaidCents).toBe(0);

    const replay = await refundBookingPayment({
      bookingId: "bk_1",
      reason: "Full cancel",
      idempotencyKey: "full-retry-key",
      initiatedByUserId: "admin_1",
      provider: stub,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });
    expect(replay.refundedCents).toBe(13_000);
    expect(replay.refunds).toHaveLength(1);
    expect(db.refunds.size).toBe(1);
  });

  it("replays a deposit-sized refund on a multi-payment booking without double-refunding the balance payment", async () => {
    const db = createFakeFinanceDb({
      bookings: [makeBooking()],
      payments: [
        {
          id: "pay_dep",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_stub_dep",
          paymentType: "DEPOSIT",
          status: "PAID",
          amountCents: 3_250,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:dep",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: new Date("2026-12-01T10:00:00.000Z"),
          updatedAt: NOW,
        },
        {
          id: "pay_bal",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_stub_bal",
          paymentType: "BALANCE",
          status: "PAID",
          amountCents: 9_750,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:bal",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: new Date("2026-12-01T11:00:00.000Z"),
          updatedAt: NOW,
        },
      ],
    });
    const stub = new StubPaymentProvider();

    const first = await refundBookingPayment({
      bookingId: "bk_1",
      amountCents: 3_250,
      reason: "Partial goodwill",
      idempotencyKey: "partial-same-key",
      initiatedByUserId: "admin_1",
      provider: stub,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });
    expect(first.refundedCents).toBe(3_250);
    expect(db.bookings.get("bk_1")?.amountPaidCents).toBe(9_750);

    const replay = await refundBookingPayment({
      bookingId: "bk_1",
      amountCents: 3_250,
      reason: "Partial goodwill",
      idempotencyKey: "partial-same-key",
      initiatedByUserId: "admin_1",
      provider: stub,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });
    expect(replay.refundedCents).toBe(3_250);
    expect(replay.refunds).toHaveLength(1);
    expect(replay.refunds[0]?.paymentId).toBe("pay_dep");
    expect(db.refunds.size).toBe(1);
    expect(db.bookings.get("bk_1")?.amountPaidCents).toBe(9_750);

    // Reusing the same idempotency key with a different amount is rejected
    await expect(
      refundBookingPayment({
        bookingId: "bk_1",
        amountCents: 5_000,
        reason: "Different amount",
        idempotencyKey: "partial-same-key",
        initiatedByUserId: "admin_1",
        provider: stub,
        storage: noopStorage,
        client: db.client,
        now: NOW,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("does not create a negative REFUND_ADJUSTMENT when refunding a deposit-only booking without BOOKING_NET", async () => {
    const db = createFakeFinanceDb({
      bookings: [
        makeBooking({
          status: "CANCELLED_BY_CUSTOMER",
          depositDueCents: 3_250,
          amountPaidCents: 3_250,
          // ensureSettlement writes partnerNetCents after deposit, without creating BOOKING_NET
          partnerNetCents: 9_132,
        }),
      ],
      payments: [
        {
          id: "pay_dep",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_stub_dep_only",
          paymentType: "DEPOSIT",
          status: "PAID",
          amountCents: 3_250,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:dep",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      payoutLineItems: [],
    });

    const res = await refundBookingPayment({
      bookingId: "bk_1",
      reason: "Deposit cancelled",
      idempotencyKey: "cancel-dep",
      initiatedByUserId: "user_1",
      provider: new StubPaymentProvider(),
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });

    expect(res.refundedCents).toBe(3_250);
    expect(res.bookingStatus).toBe("REFUNDED");
    expect(db.payoutLineItems).toHaveLength(0);
    expect(db.invoices).toHaveLength(1);
    expect(db.invoices[0]?.invoiceType).toBe("CREDIT_NOTE");
    expect(db.invoices[0]?.totalCents).toBe(3_250);
  });

  it("reconciles multi-partial refunds (3 chunks) to exact zero on partner ledger and exact VAT totals", async () => {
    const db = createFakeFinanceDb({
      bookings: [makeBooking()],
      payments: [
        {
          id: "pay_1",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_stub_3chunks",
          paymentType: "FULL",
          status: "PAID",
          amountCents: 13_000,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:full",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      payoutLineItems: [
        {
          id: "pli_net_1",
          payoutId: null,
          partnerOrgId: "org_1",
          bookingId: "bk_1",
          refundId: null,
          lineType: "BOOKING_NET",
          grossCents: 10_744,
          commissionCents: 1_612,
          refundCents: 0,
          netCents: 9_132,
          eligibleAt: NOW,
          createdAt: NOW,
        },
      ],
    });
    const stub = new StubPaymentProvider();

    for (const [idx, amountCents] of [4_333, 4_333, 4_334].entries()) {
      await refundBookingPayment({
        bookingId: "bk_1",
        amountCents,
        reason: `Chunk ${idx + 1}`,
        idempotencyKey: `chunk-${idx + 1}`,
        initiatedByUserId: "admin_1",
        provider: stub,
        storage: noopStorage,
        client: db.client,
        now: NOW,
      });
    }

    const totalGross = db.payoutLineItems.reduce((sum, l) => sum + l.grossCents, 0);
    const totalCommission = db.payoutLineItems.reduce((sum, l) => sum + l.commissionCents, 0);
    const totalNet = db.payoutLineItems.reduce((sum, l) => sum + l.netCents, 0);
    expect(totalGross).toBe(0);
    expect(totalCommission).toBe(0);
    expect(totalNet).toBe(0);

    const creditSub = db.invoices.reduce((sum, i) => sum + i.subtotalCents, 0);
    const creditVat = db.invoices.reduce((sum, i) => sum + i.vatCents, 0);
    const creditTotal = db.invoices.reduce((sum, i) => sum + i.totalCents, 0);
    expect(creditSub).toBe(10_744);
    expect(creditVat).toBe(2_256);
    expect(creditTotal).toBe(13_000);
  });

  it("marks a pre-created PENDING refund row as FAILED on definitive 4xx provider error", async () => {
    const db = createFakeFinanceDb({
      bookings: [makeBooking()],
      payments: [
        {
          id: "pay_1",
          bookingId: "bk_1",
          provider: "mollie",
          externalPaymentId: "tr_mollie_1",
          paymentType: "FULL",
          status: "PAID",
          amountCents: 13_000,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:m1",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    });

    const failingProvider: PaymentProvider = {
      provider: "mollie",
      createPayment: vi.fn(),
      getPayment: vi.fn(),
      getRefund: vi.fn(),
      createRefund: vi.fn(async () => {
        throw new ApiError(409, "CONFLICT", "Provider rejected refund");
      }),
    };

    await expect(
      refundBookingPayment({
        bookingId: "bk_1",
        amountCents: 5_000,
        reason: "Bad refund",
        idempotencyKey: "fail-4xx",
        initiatedByUserId: "admin_1",
        provider: failingProvider,
        storage: noopStorage,
        client: db.client,
        now: NOW,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    const created = [...db.refunds.values()];
    expect(created).toHaveLength(1);
    expect(created[0]?.status).toBe("FAILED");
    expect(created[0]?.externalRefundId).toBeNull();
  });

  it("blocks cross-provider refunds, webhooks, stale sweeps, and post-goodwill-refund checkouts", async () => {
    const db = createFakeFinanceDb({
      bookings: [
        makeBooking({
          amountPaidCents: 8_000, // paid 13_000, goodwill refunded 5_000
        }),
      ],
      payments: [
        {
          id: "pay_mollie",
          bookingId: "bk_1",
          provider: "mollie",
          externalPaymentId: "tr_real_mollie_1",
          paymentType: "FULL",
          status: "PAID",
          amountCents: 13_000,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:mollie",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "pay_open_stub",
          bookingId: "bk_1",
          provider: "stub",
          externalPaymentId: "tr_stub_stale_1",
          paymentType: "FULL",
          status: "OPEN",
          amountCents: 13_000,
          currency: "EUR",
          method: null,
          idempotencyKey: "bk_1:stub_stale",
          checkoutUrl: null,
          paidAt: null,
          expiresAt: null,
          createdAt: new Date("2026-12-01T08:00:00.000Z"),
          updatedAt: NOW,
        },
      ],
    });

    const stub = new StubPaymentProvider();
    const mollieSpy: PaymentProvider = {
      provider: "mollie",
      createPayment: vi.fn(),
      getPayment: vi.fn(),
      createRefund: vi.fn(),
      getRefund: vi.fn(),
    };

    // Cannot refund a mollie payment using stub provider
    await expect(
      refundBookingPayment({
        bookingId: "bk_1",
        amountCents: 1_000,
        reason: "Mismatch",
        idempotencyKey: "cross-provider",
        initiatedByUserId: "admin_1",
        provider: stub,
        storage: noopStorage,
        client: db.client,
        now: NOW,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Reconciling a stub payment with Mollie provider never calls Mollie API
    const ignored = await reconcileProviderPayment({
      externalPaymentId: "tr_stub_stale_1",
      provider: mollieSpy,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });
    expect(ignored.outcome).toBe("UNKNOWN_PAYMENT");
    expect(mollieSpy.getPayment).not.toHaveBeenCalled();

    // Stale payment sweep for Mollie ignores stub payments
    const stale = await reconcileStalePayments({
      provider: mollieSpy,
      storage: noopStorage,
      client: db.client,
      olderThan: NOW,
      now: NOW,
    });
    expect(stale.checked).toBe(0);

    // Booking that was fully paid (13_000) and then goodwill-refunded (5_000) must not ask for another payment
    await expect(
      createBookingCheckout({
        bookingId: "bk_1",
        idempotencyKey: "post-goodwill",
        redirectUrl: "http://localhost:3000/boekingen/bk_1",
        webhookUrl: null,
        provider: mollieSpy,
        storage: noopStorage,
        client: db.client,
        now: NOW,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("reverses amountPaidCents and unattached REFUND_ADJUSTMENT when a PENDING refund transitions to FAILED", async () => {
    const db = createFakeFinanceDb({
      bookings: [makeBooking({ amountPaidCents: 8_000 })],
      payments: [
        {
          id: "pay_1",
          bookingId: "bk_1",
          provider: "mollie",
          externalPaymentId: "tr_mollie_async",
          paymentType: "FULL",
          status: "PAID",
          amountCents: 13_000,
          currency: "EUR",
          method: "ideal",
          idempotencyKey: "bk_1:m",
          checkoutUrl: null,
          paidAt: NOW,
          expiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      refunds: [
        {
          id: "ref_async",
          paymentId: "pay_1",
          bookingId: "bk_1",
          externalRefundId: "re_mollie_async",
          amountCents: 5_000,
          reason: "Async refund",
          status: "PENDING",
          initiatedByUserId: "admin_1",
          idempotencyKey: "bk_1:async:pay_1",
          processedAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      payoutLineItems: [
        {
          id: "pli_adj",
          payoutId: null,
          partnerOrgId: "org_1",
          bookingId: "bk_1",
          refundId: "ref_async",
          lineType: "REFUND_ADJUSTMENT",
          grossCents: -4_132,
          commissionCents: -620,
          refundCents: 5_000,
          netCents: -3_512,
          eligibleAt: NOW,
          createdAt: NOW,
        },
      ],
    });

    const mollieFailedRefund: PaymentProvider = {
      provider: "mollie",
      createPayment: vi.fn(),
      getPayment: vi.fn(),
      createRefund: vi.fn(),
      getRefund: vi.fn(async () => ({
        id: "re_mollie_async",
        paymentId: "tr_mollie_async",
        status: "failed",
        amountCents: 5_000,
      })),
    };

    const res = await refreshRefundStatus({
      refundId: "ref_async",
      provider: mollieFailedRefund,
      storage: noopStorage,
      client: db.client,
      now: NOW,
    });

    expect(res.status).toBe("FAILED");
    expect(db.bookings.get("bk_1")?.amountPaidCents).toBe(13_000);
    expect(db.payoutLineItems).toHaveLength(0);
  });
});
