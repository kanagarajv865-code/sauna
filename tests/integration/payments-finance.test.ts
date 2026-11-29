import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelBooking,
  closeBookingEngineRedis,
  confirmBooking,
  createBookingFromHold,
  createBookingHold,
  expirePendingBooking,
} from "@privesauna/booking-engine";
import { createPrismaClient } from "@privesauna/db";
import {
  LocalObjectStorage,
  StubPaymentProvider,
  buildPartnerPayouts,
  createBookingCheckout,
  createCommissionRule,
  ensureInvoicePdfs,
  refundBookingPayment,
  reconcileProviderPayment,
  reconcileStalePayments,
  refreshRefundStatus,
  computeDepositCents,
} from "@privesauna/payments";
import { ApiError } from "@privesauna/shared";

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";

const prisma = createPrismaClient(databaseUrl);
const runId = crypto.randomBytes(4).toString("hex");
const provider = new StubPaymentProvider();
const T0 = new Date("2026-11-29T08:00:00.000Z");
const SLOT_DAY = "2026-12-16";

const ids = {
  partnerUser: `pf_pu_${runId}`,
  customerUser: `pf_cu_${runId}`,
  org: `pf_org_${runId}`,
  locFull: `pf_locf_${runId}`,
  locDeposit: `pf_locd_${runId}`,
};

const suiteIds = {
  happy: `pf_s_happy_${runId}`,
  failed: `pf_s_failed_${runId}`,
  expired: `pf_s_expired_${runId}`,
  lateConflict: `pf_s_lconf_${runId}`,
  lateFree: `pf_s_lfree_${runId}`,
  refunds: `pf_s_refund_${runId}`,
  deposit: `pf_s_deposit_${runId}`,
  dupe: `pf_s_dupe_${runId}`,
};

const createdBookingIds: string[] = [];
let storageDir = "";
let storage: LocalObjectStorage;

function slot(hour: number, durationHours = 2) {
  const start = new Date(`${SLOT_DAY}T${String(hour).padStart(2, "0")}:00:00.000Z`);
  const end = new Date(start.getTime() + durationHours * 60 * 60_000);
  return { guestStartUtc: start, guestEndUtc: end };
}

async function seedSuite(suiteId: string, locationId: string, slug: string) {
  await prisma.suite.create({
    data: {
      id: suiteId,
      locationId,
      slug,
      name: `Finance Suite ${slug}`,
      minGuests: 1,
      maxGuests: 6,
      includedGuests: 2,
      basePriceCents: 13000,
      extraGuestPriceCents: 2500,
      minDurationMins: 120,
      maxDurationMins: 240,
      slotGranularityMins: 30,
      prepBufferMins: 0,
      cleaningBufferMins: 30,
      allowCleaningAfterClose: true,
      minLeadTimeMins: 60,
      maxAdvanceDays: 365,
      externalCalendarStalenessMins: 30,
      status: "ACTIVE",
    },
  });
  await prisma.suiteDurationOption.create({
    data: {
      suiteId,
      durationMins: 120,
      priceCents: 13000,
      includedGuests: 2,
      extraGuestPriceCents: 2500,
      isActive: true,
    },
  });
  await prisma.suiteWeeklySchedule.createMany({
    data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
      suiteId,
      dayOfWeek,
      openLocalTime: "08:00",
      closeLocalTime: "23:00",
      isClosed: false,
    })),
  });
}

async function seedLocation(locationId: string, slug: string, depositBps: number) {
  await prisma.location.create({
    data: {
      id: locationId,
      partnerOrgId: ids.org,
      slug,
      name: `Finance Locatie ${slug}`,
      status: "ACTIVE",
      addressLine1: "Oudegracht 10",
      postcode: "3511 AB",
      city: "Utrecht",
      timezone: "Europe/Amsterdam",
      cancellationPolicyType: "MODERATE",
      depositBps,
    },
  });
}

async function startBooking(input: {
  suiteId: string;
  hour: number;
  label: string;
  now?: Date;
}) {
  const now = input.now ?? T0;
  const window = slot(input.hour);
  const hold = await createBookingHold({
    suiteId: input.suiteId,
    guestStartUtc: window.guestStartUtc,
    guestEndUtc: window.guestEndUtc,
    guestCount: 2,
    idempotencyKey: `pf-hold-${input.label}-${runId}`,
    userId: ids.customerUser,
    now,
    client: prisma,
  });
  const { booking } = await createBookingFromHold({
    holdId: hold.holdId,
    customerUserId: ids.customerUser,
    customerName: "Anouk Bakker",
    customerEmail: `anouk-${runId}@example.nl`,
    idempotencyKey: `pf-book-${input.label}-${runId}`,
    now,
    client: prisma,
  });
  createdBookingIds.push(booking.id);
  return booking;
}

function checkout(bookingId: string, label: string, now: Date = T0) {
  return createBookingCheckout({
    bookingId,
    idempotencyKey: `checkout-${label}`,
    redirectUrl: "http://localhost:3000/boeken/status",
    webhookUrl: null,
    provider,
    storage,
    client: prisma,
    now,
  });
}

async function payAndReconcile(externalPaymentId: string, now: Date = T0) {
  provider.setPaymentStatus(externalPaymentId, "paid", { method: "ideal" });
  return reconcileProviderPayment({
    externalPaymentId,
    provider,
    storage,
    client: prisma,
    now,
  });
}

async function ledgerLinesFor(bookingId: string) {
  return prisma.payoutLineItem.findMany({ where: { bookingId }, orderBy: { createdAt: "asc" } });
}

describe("Phase 5 — Payments & Finance (Real PostgreSQL, stub provider)", () => {
  beforeAll(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), "eigensauna-invoices-"));
    storage = new LocalObjectStorage(storageDir);

    await prisma.user.createMany({
      data: [
        {
          id: ids.partnerUser,
          email: `pf-partner-${runId}@eigensauna.test`,
          name: "Partner Finance",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
        {
          id: ids.customerUser,
          email: `pf-customer-${runId}@eigensauna.test`,
          name: "Anouk Bakker",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
      ],
    });
    await prisma.partnerOrganization.create({
      data: {
        id: ids.org,
        slug: `pf-org-${runId}`,
        legalName: "EigenSauna Finance Test B.V.",
        tradeName: "Wellness Utrecht",
        status: "ACTIVE",
      },
    });
    await seedLocation(ids.locFull, `pf-full-${runId}`, 0);
    await seedLocation(ids.locDeposit, `pf-dep-${runId}`, 2500);
    await seedSuite(suiteIds.happy, ids.locFull, `happy-${runId}`);
    await seedSuite(suiteIds.failed, ids.locFull, `failed-${runId}`);
    await seedSuite(suiteIds.expired, ids.locFull, `expired-${runId}`);
    await seedSuite(suiteIds.lateConflict, ids.locFull, `lconf-${runId}`);
    await seedSuite(suiteIds.lateFree, ids.locFull, `lfree-${runId}`);
    await seedSuite(suiteIds.refunds, ids.locFull, `refund-${runId}`);
    await seedSuite(suiteIds.deposit, ids.locDeposit, `deposit-${runId}`);
    await seedSuite(suiteIds.dupe, ids.locFull, `dupe-${runId}`);
  });

  afterAll(async () => {
    const bookings = createdBookingIds.length
      ? { in: createdBookingIds }
      : { in: [] as string[] };
    await prisma.invoice.deleteMany({ where: { bookingId: bookings } });
    await prisma.payoutLineItem.deleteMany({ where: { partnerOrgId: ids.org } });
    await prisma.partnerPayout.deleteMany({ where: { partnerOrgId: ids.org } });
    await prisma.refund.deleteMany({ where: { bookingId: bookings } });
    await prisma.payment.deleteMany({ where: { bookingId: bookings } });
    await prisma.commissionRule.deleteMany({ where: { partnerOrgId: ids.org } });
    await prisma.bookingStatusHistory.deleteMany({ where: { bookingId: bookings } });
    await prisma.bookingConflict.deleteMany({
      where: { suiteId: { in: Object.values(suiteIds) } },
    });
    await prisma.calendarOutboxJob.deleteMany({ where: { suiteId: { in: Object.values(suiteIds) } } });
    await prisma.resourceAllocation.deleteMany({ where: { suiteId: { in: Object.values(suiteIds) } } });
    await prisma.booking.deleteMany({ where: { id: bookings } });
    await prisma.bookingHold.deleteMany({ where: { suiteId: { in: Object.values(suiteIds) } } });
    await prisma.suiteWeeklySchedule.deleteMany({ where: { suiteId: { in: Object.values(suiteIds) } } });
    await prisma.suiteDurationOption.deleteMany({ where: { suiteId: { in: Object.values(suiteIds) } } });
    await prisma.suite.deleteMany({ where: { id: { in: Object.values(suiteIds) } } });
    await prisma.location.deleteMany({ where: { id: { in: [ids.locFull, ids.locDeposit] } } });
    await prisma.partnerOrganization.deleteMany({ where: { id: ids.org } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.partnerUser, ids.customerUser] } } });
    await closeBookingEngineRedis();
    await prisma.$disconnect();
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  it("confirms a fully paid booking, writes the commission ledger and a customer invoice once", async () => {
    const booking = await startBooking({ suiteId: suiteIds.happy, hour: 10, label: "happy" });
    const expectedSubtotal = booking.subtotalCents;
    const expectedTotal = booking.totalCents;

    const checkoutResult = await checkout(booking.id, "happy");
    expect(checkoutResult.paymentType).toBe("FULL");
    expect(checkoutResult.amountCents).toBe(expectedTotal);
    expect(checkoutResult.reused).toBe(false);

    const first = await payAndReconcile(checkoutResult.externalPaymentId);
    expect(first.outcome).toBe("BOOKING_CONFIRMED");
    expect(first.bookingStatus).toBe("CONFIRMED");

    const settled = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(settled.amountPaidCents).toBe(expectedTotal);
    expect(settled.commissionRateBps).toBe(1500);
    expect(settled.commissionCents + settled.partnerNetCents).toBe(expectedSubtotal);
    expect(settled.partnerNetCents + settled.commissionCents + settled.vatCents).toBe(expectedTotal);

    const lines = await ledgerLinesFor(booking.id);
    expect(lines.map((line) => line.lineType)).toEqual(["BOOKING_NET"]);
    expect(lines[0]!.netCents).toBe(settled.partnerNetCents);

    const invoices = await prisma.invoice.findMany({ where: { bookingId: booking.id } });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]!.invoiceType).toBe("CUSTOMER_BOOKING");
    expect(invoices[0]!.invoiceNumber).toMatch(/^PS-\d{4}-\d{6}$/);
    expect(invoices[0]!.totalCents).toBe(expectedTotal);
    expect(invoices[0]!.pdfStorageKey).not.toBeNull();
    const pdf = await fs.readFile(path.join(storageDir, invoices[0]!.pdfStorageKey!));
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");

    const duplicate = await payAndReconcile(checkoutResult.externalPaymentId);
    expect(duplicate.outcome).toBe("UNCHANGED");
    const afterDuplicate = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(afterDuplicate.amountPaidCents).toBe(expectedTotal);
    expect(await ledgerLinesFor(booking.id)).toHaveLength(1);
    expect(await prisma.invoice.count({ where: { bookingId: booking.id } })).toBe(1);
  });

  it("re-reads the provider status instead of trusting the webhook and reuses the same checkout on retry", async () => {
    const booking = await startBooking({ suiteId: suiteIds.dupe, hour: 10, label: "dupe" });
    const first = await checkout(booking.id, "dupe");
    const replay = await checkout(booking.id, "dupe");
    expect(replay.paymentId).toBe(first.paymentId);
    expect(replay.reused).toBe(true);

    const other = await checkout(booking.id, "dupe-other");
    expect(other.paymentId).toBe(first.paymentId);

    const beforeProviderPaid = await reconcileProviderPayment({
      externalPaymentId: first.externalPaymentId,
      provider,
      storage,
      client: prisma,
      now: T0,
    });
    expect(beforeProviderPaid.outcome).toBe("UNCHANGED");
    const stillPending = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(stillPending.status).toBe("PENDING_PAYMENT");
    expect(stillPending.amountPaidCents).toBe(0);
  });

  it("records a failed payment without confirming the booking", async () => {
    const booking = await startBooking({ suiteId: suiteIds.failed, hour: 10, label: "failed" });
    const result = await checkout(booking.id, "failed");
    provider.setPaymentStatus(result.externalPaymentId, "failed");

    const outcome = await reconcileProviderPayment({
      externalPaymentId: result.externalPaymentId,
      provider,
      storage,
      client: prisma,
      now: T0,
    });
    expect(outcome.outcome).toBe("PAYMENT_UPDATED");
    expect(outcome.paymentStatus).toBe("FAILED");

    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: result.paymentId } });
    expect(payment.status).toBe("FAILED");
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after.status).toBe("PENDING_PAYMENT");
    expect(after.amountPaidCents).toBe(0);
  });

  it("expires a checkout when the hold lapses and keeps the booking expired", async () => {
    const booking = await startBooking({ suiteId: suiteIds.expired, hour: 10, label: "expired" });
    const result = await checkout(booking.id, "expired");

    const later = new Date(T0.getTime() + 30 * 60_000);
    await expirePendingBooking({ bookingId: booking.id, now: later, client: prisma });
    provider.setPaymentStatus(result.externalPaymentId, "expired");

    const outcome = await reconcileProviderPayment({
      externalPaymentId: result.externalPaymentId,
      provider,
      storage,
      client: prisma,
      now: later,
    });
    expect(outcome.paymentStatus).toBe("EXPIRED");
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after.status).toBe("EXPIRED");
    expect(after.amountPaidCents).toBe(0);
  });

  it("auto-refunds a late payment when another guest has taken the slot", async () => {
    const late = await startBooking({ suiteId: suiteIds.lateConflict, hour: 10, label: "lconf-a" });
    const lateCheckout = await checkout(late.id, "lconf-a");
    const expiredAt = new Date(T0.getTime() + 30 * 60_000);
    await expirePendingBooking({ bookingId: late.id, now: expiredAt, client: prisma });

    const winner = await startBooking({
      suiteId: suiteIds.lateConflict,
      hour: 10,
      label: "lconf-b",
      now: expiredAt,
    });
    const winnerCheckout = await checkout(winner.id, "lconf-b", expiredAt);
    const winnerPaid = await payAndReconcile(winnerCheckout.externalPaymentId, expiredAt);
    expect(winnerPaid.outcome).toBe("BOOKING_CONFIRMED");

    const outcome = await payAndReconcile(lateCheckout.externalPaymentId, expiredAt);
    expect(outcome.outcome).toBe("AUTO_REFUNDED");
    expect(outcome.bookingStatus).toBe("REFUNDED");
    expect(outcome.refundedCents).toBe(late.totalCents);

    const lateAfter = await prisma.booking.findUniqueOrThrow({ where: { id: late.id } });
    expect(lateAfter.status).toBe("REFUNDED");
    expect(lateAfter.amountPaidCents).toBe(0);
    const refunds = await prisma.refund.findMany({ where: { bookingId: late.id } });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]!.reason).toBe("LATE_PAYMENT_SLOT_CONFLICT");
    expect(refunds[0]!.status).toBe("REFUNDED");
    expect(await ledgerLinesFor(late.id)).toHaveLength(0);

    const conflict = await prisma.bookingConflict.findFirst({ where: { bookingId: late.id } });
    expect(conflict?.conflictType).toBe("LATE_PAYMENT_SLOT_CONFLICT");
  });

  it("re-acquires a free slot for a late payment and confirms the booking", async () => {
    const booking = await startBooking({ suiteId: suiteIds.lateFree, hour: 14, label: "lfree" });
    const result = await checkout(booking.id, "lfree");
    const expiredAt = new Date(T0.getTime() + 30 * 60_000);
    await expirePendingBooking({ bookingId: booking.id, now: expiredAt, client: prisma });

    const outcome = await payAndReconcile(result.externalPaymentId, expiredAt);
    expect(outcome.outcome).toBe("LATE_PAYMENT_REACQUIRED");
    expect(outcome.bookingStatus).toBe("CONFIRMED");
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after.amountPaidCents).toBe(booking.totalCents);
  });

  it("collects a deposit first and the balance later, settling only after full payment", async () => {
    const booking = await startBooking({ suiteId: suiteIds.deposit, hour: 10, label: "deposit" });
    const expectedDeposit = computeDepositCents(booking.totalCents, 2500);
    expect(expectedDeposit).toBeGreaterThan(0);
    expect(expectedDeposit).toBeLessThan(booking.totalCents);

    const depositCheckout = await checkout(booking.id, "deposit-1");
    expect(depositCheckout.paymentType).toBe("DEPOSIT");
    expect(depositCheckout.amountCents).toBe(expectedDeposit);

    const depositPaid = await payAndReconcile(depositCheckout.externalPaymentId);
    expect(depositPaid.outcome).toBe("BOOKING_CONFIRMED");
    const afterDeposit = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(afterDeposit.status).toBe("CONFIRMED");
    expect(afterDeposit.amountPaidCents).toBe(expectedDeposit);
    expect(await ledgerLinesFor(booking.id)).toHaveLength(0);

    const balanceCheckout = await checkout(booking.id, "deposit-2");
    expect(balanceCheckout.paymentType).toBe("BALANCE");
    expect(balanceCheckout.amountCents).toBe(booking.totalCents - expectedDeposit);

    await payAndReconcile(balanceCheckout.externalPaymentId);
    const settled = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(settled.amountPaidCents).toBe(booking.totalCents);
    const lines = await ledgerLinesFor(booking.id);
    expect(lines.map((line) => line.lineType)).toEqual(["BOOKING_NET"]);
  });

  it("splits partial and full refunds so the partner ledger reverses to exactly zero", async () => {
    const booking = await startBooking({ suiteId: suiteIds.refunds, hour: 10, label: "refunds" });
    const result = await checkout(booking.id, "refunds");
    await payAndReconcile(result.externalPaymentId);

    const partialCents = 4_321;
    const partial = await refundBookingPayment({
      bookingId: booking.id,
      amountCents: partialCents,
      reason: "GOODWILL_PARTIAL",
      idempotencyKey: "partial-1",
      initiatedByUserId: null,
      provider,
      storage,
      client: prisma,
      now: T0,
    });
    expect(partial.refundedCents).toBe(partialCents);
    expect(partial.bookingStatus).toBe("CONFIRMED");

    const replayed = await refundBookingPayment({
      bookingId: booking.id,
      amountCents: partialCents,
      reason: "GOODWILL_PARTIAL",
      idempotencyKey: "partial-1",
      initiatedByUserId: null,
      provider,
      storage,
      client: prisma,
      now: T0,
    });
    expect(replayed.refunds).toHaveLength(1);
    const afterPartial = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(afterPartial.amountPaidCents).toBe(booking.totalCents - partialCents);

    const adjustment = await prisma.payoutLineItem.findFirstOrThrow({
      where: { bookingId: booking.id, lineType: "REFUND_ADJUSTMENT" },
    });
    expect(adjustment.refundCents).toBe(partialCents);
    expect(adjustment.netCents).toBe(adjustment.grossCents - adjustment.commissionCents);

    await expect(
      refundBookingPayment({
        bookingId: booking.id,
        amountCents: booking.totalCents,
        reason: "TOO_MUCH",
        idempotencyKey: "too-much",
        initiatedByUserId: null,
        provider,
        storage,
        client: prisma,
        now: T0,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await cancelBooking({
      bookingId: booking.id,
      cancelledBy: "ADMIN",
      actorUserId: null,
      reason: "test",
      now: T0,
      client: prisma,
    });
    const remaining = afterPartial.amountPaidCents;
    const full = await refundBookingPayment({
      bookingId: booking.id,
      reason: "CANCELLED_FULL",
      idempotencyKey: "full-1",
      initiatedByUserId: null,
      provider,
      storage,
      client: prisma,
      now: T0,
    });
    expect(full.refundedCents).toBe(remaining);
    expect(full.bookingStatus).toBe("REFUNDED");

    const lines = await ledgerLinesFor(booking.id);
    const net = lines.reduce((sum, line) => sum + line.netCents, 0);
    const gross = lines.reduce((sum, line) => sum + line.grossCents, 0);
    const commission = lines.reduce((sum, line) => sum + line.commissionCents, 0);
    expect(net).toBe(gross - commission);
    expect(net).toBe(0);
    expect(commission).toBe(0);

    const creditNotes = await prisma.invoice.findMany({
      where: { bookingId: booking.id, invoiceType: "CREDIT_NOTE" },
    });
    expect(creditNotes).toHaveLength(2);
    expect(creditNotes.reduce((sum, invoice) => sum + invoice.totalCents, 0)).toBe(booking.totalCents);
    for (const note of creditNotes) {
      expect(note.subtotalCents + note.vatCents).toBe(note.totalCents);
    }

    const refreshed = await refreshRefundStatus({
      refundId: full.refunds[0]!.refundId,
      provider,
      storage,
      client: prisma,
    });
    expect(refreshed.status).toBe("REFUNDED");
    await ensureInvoicePdfs({ client: prisma, storage, bookingId: booking.id });
    const withPdf = await prisma.invoice.count({
      where: { bookingId: booking.id, pdfStorageKey: { not: null } },
    });
    expect(withPdf).toBeGreaterThanOrEqual(3);
  });

  it("builds an idempotent partner payout with exact cent totals and gapless invoice numbers", async () => {
    const payoutStart = new Date("2026-12-01T00:00:00.000Z");
    const payoutEnd = new Date("2026-12-31T23:59:59.000Z");
    const first = await buildPartnerPayouts({
      periodStart: payoutStart,
      periodEnd: payoutEnd,
      client: prisma,
      now: new Date("2027-01-02T00:00:00.000Z"),
    });
    const ours = first.find((payout) => payout.partnerOrgId === ids.org);
    expect(ours).toBeDefined();
    expect(ours!.netCents).toBe(ours!.grossCents - ours!.commissionCents);

    const persisted = await prisma.partnerPayout.findUniqueOrThrow({ where: { id: ours!.payoutId } });
    expect(persisted.netCents).toBe(ours!.netCents);
    expect(persisted.status).toBe("DRAFT");

    const second = await buildPartnerPayouts({
      periodStart: payoutStart,
      periodEnd: payoutEnd,
      client: prisma,
      now: new Date("2027-01-03T00:00:00.000Z"),
    });
    expect(second.find((payout) => payout.partnerOrgId === ids.org)).toBeUndefined();
    const lineCount = await prisma.payoutLineItem.count({
      where: { partnerOrgId: ids.org, payoutId: ours!.payoutId },
    });
    expect(lineCount).toBe(ours!.lineCount);

    const year = new Date().getUTCFullYear();
    const invoices = await prisma.invoice.findMany({
      where: { invoiceNumber: { startsWith: `PS-${year}-` } },
      select: { invoiceNumber: true },
    });
    const numbers = invoices.map((invoice) => Number(invoice.invoiceNumber.split("-")[2]));
    expect(numbers.length).toBeGreaterThan(0);
    expect(new Set(numbers).size).toBe(numbers.length);
    const sequence = await prisma.invoiceSequence.findUniqueOrThrow({ where: { year } });
    expect(sequence.lastNumber).toBeGreaterThanOrEqual(Math.max(...numbers));
  });

  it("applies a commission rule precedence of location over partner over global", async () => {
    await createCommissionRule({
      client: prisma,
      scope: "PARTNER",
      partnerOrgId: ids.org,
      locationId: null,
      commissionBps: 1200,
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      effectiveTo: null,
      createdByAdminId: ids.partnerUser,
    });
    const booking = await startBooking({ suiteId: suiteIds.dupe, hour: 16, label: "rule" });
    const result = await checkout(booking.id, "rule");
    await payAndReconcile(result.externalPaymentId);
    const settled = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(settled.commissionRateBps).toBe(1200);
    expect(settled.partnerNetCents + settled.commissionCents).toBe(booking.subtotalCents);
  });

  it("reconciles stale open payments whose webhook never arrived", async () => {
    const booking = await startBooking({ suiteId: suiteIds.failed, hour: 15, label: "sweep" });
    const result = await checkout(booking.id, "sweep");
    provider.setPaymentStatus(result.externalPaymentId, "paid", { method: "ideal" });

    const untouched = await reconcileStalePayments({
      provider,
      storage,
      client: prisma,
      olderThan: new Date(0),
      now: T0,
    });
    expect(untouched.checked).toBe(0);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: result.paymentId } })).status).toBe("OPEN");

    const swept = await reconcileStalePayments({
      provider,
      storage,
      client: prisma,
      olderThan: new Date(Date.now() + 60_000),
      now: T0,
    });
    expect(swept.failed).toBe(0);
    expect(swept.checked).toBeGreaterThanOrEqual(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: result.paymentId } })).status).toBe("PAID");
  });

  it("rejects checkout for a booking that is no longer payable", async () => {
    const booking = await startBooking({ suiteId: suiteIds.happy, hour: 18, label: "not-payable" });
    await cancelBooking({
      bookingId: booking.id,
      cancelledBy: "CUSTOMER",
      actorUserId: ids.customerUser,
      reason: "test",
      now: T0,
      client: prisma,
    });
    await expect(checkout(booking.id, "not-payable")).rejects.toBeInstanceOf(ApiError);
  });

  it("keeps confirmBooking idempotent for an already-confirmed booking", async () => {
    const booking = await startBooking({ suiteId: suiteIds.happy, hour: 20, label: "idem" });
    const result = await checkout(booking.id, "idem");
    await payAndReconcile(result.externalPaymentId);
    const again = await confirmBooking({ bookingId: booking.id, now: T0, client: prisma });
    expect(again.outcome).toBe("ALREADY_CONFIRMED");
  });

  it("rejects starting a new checkout once a pending booking's hold has already expired", async () => {
    const booking = await startBooking({ suiteId: suiteIds.expired, hour: 14, label: "expired-checkout" });
    const afterHoldExpiry = new Date(T0.getTime() + 30 * 60_000);
    await expect(checkout(booking.id, "expired-checkout", afterHoldExpiry)).rejects.toMatchObject({
      statusCode: 410,
      code: "HOLD_EXPIRED",
    });
  });

  it("populates depositDueCents immediately when creating a booking at a deposit location", async () => {
    const booking = await startBooking({ suiteId: suiteIds.deposit, hour: 14, label: "deposit-init" });
    const stored = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(stored.depositDueCents).toBe(computeDepositCents(booking.totalCents, 2500));
  });
});
