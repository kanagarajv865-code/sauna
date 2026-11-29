import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkRedisHealth,
  closeBookingEngineRedis,
  confirmBooking,
  createBookingFromHold,
  createBookingHold,
  incrementRedisRateLimitWindow,
  reapExpiredHolds,
} from "@privesauna/booking-engine";
import {
  createPrismaClient,
  getAdminPlatformSummary,
  getPartnerOrganizationForPrincipal,
  loadAuthPrincipalByUserId,
} from "@privesauna/db";
import {
  LocalObjectStorage,
  StubPaymentProvider,
  createBookingCheckout,
  reconcileProviderPayment,
  refundBookingPayment,
} from "@privesauna/payments";
import { ApiError } from "@privesauna/shared";

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";
const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

const prisma = createPrismaClient(databaseUrl);
const runId = crypto.randomBytes(4).toString("hex");
const provider = new StubPaymentProvider();
const T0 = new Date("2026-11-29T08:00:00.000Z");
const SLOT_DAY = "2026-12-22";

const ids = {
  partnerAUser: `p10_pa_${runId}`,
  partnerBUser: `p10_pb_${runId}`,
  customerUser: `p10_cu_${runId}`,
  orgA: `p10_orga_${runId}`,
  orgB: `p10_orgb_${runId}`,
  locA: `p10_loca_${runId}`,
  locB: `p10_locb_${runId}`,
  suiteStorm: `p10_s_storm_${runId}`,
  suiteBuffer: `p10_s_buf_${runId}`,
  suiteReap: `p10_s_reap_${runId}`,
  suitePay: `p10_s_pay_${runId}`,
};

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
      name: `Chaos Suite ${slug}`,
      minGuests: 1,
      maxGuests: 6,
      includedGuests: 2,
      basePriceCents: 14000,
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
      priceCents: 14000,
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

describe("Phase 10 — QA Concurrency, Chaos & Security Regression Suite", () => {
  beforeAll(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), "eigensauna-p10-"));
    storage = new LocalObjectStorage(storageDir);

    await prisma.user.createMany({
      data: [
        {
          id: ids.partnerAUser,
          email: `p10-pa-${runId}@test.eigensauna.nl`,
          name: "Partner Alpha",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
        {
          id: ids.partnerBUser,
          email: `p10-pb-${runId}@test.eigensauna.nl`,
          name: "Partner Beta",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
        {
          id: ids.customerUser,
          email: `p10-cu-${runId}@test.eigensauna.nl`,
          name: "Customer Chaos",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
      ],
    });

    await prisma.partnerOrganization.createMany({
      data: [
        {
          id: ids.orgA,
          slug: `p10-org-a-${runId}`,
          legalName: `Chaos Wellness Alpha ${runId} B.V.`,
          tradeName: "Chaos Alpha",
          status: "ACTIVE",
        },
        {
          id: ids.orgB,
          slug: `p10-org-b-${runId}`,
          legalName: `Chaos Wellness Beta ${runId} B.V.`,
          tradeName: "Chaos Beta",
          status: "ACTIVE",
        },
      ],
    });

    await prisma.partnerMember.createMany({
      data: [
        { userId: ids.partnerAUser, partnerOrgId: ids.orgA, role: "OWNER" },
        { userId: ids.partnerBUser, partnerOrgId: ids.orgB, role: "OWNER" },
      ],
    });

    await prisma.location.createMany({
      data: [
        {
          id: ids.locA,
          partnerOrgId: ids.orgA,
          slug: `chaos-loc-a-${runId}`,
          name: "Chaos Locatie Alpha",
          addressLine1: "Veluweweg 10",
          postcode: "7311 AA",
          city: "Apeldoorn",
          province: "Gelderland",
          timezone: "Europe/Amsterdam",
          status: "ACTIVE",
          cancellationPolicyType: "MODERATE",
        },
        {
          id: ids.locB,
          partnerOrgId: ids.orgB,
          slug: `chaos-loc-b-${runId}`,
          name: "Chaos Locatie Beta",
          addressLine1: "Grachtweg 5",
          postcode: "3511 AA",
          city: "Utrecht",
          province: "Utrecht",
          timezone: "Europe/Amsterdam",
          status: "ACTIVE",
          cancellationPolicyType: "MODERATE",
        },
      ],
    });

    await seedSuite(ids.suiteStorm, ids.locA, `storm-${runId}`);
    await seedSuite(ids.suiteBuffer, ids.locA, `buffer-${runId}`);
    await seedSuite(ids.suiteReap, ids.locA, `reap-${runId}`);
    await seedSuite(ids.suitePay, ids.locA, `pay-${runId}`);
  });

  afterAll(async () => {
    const suiteIds = [ids.suiteStorm, ids.suiteBuffer, ids.suiteReap, ids.suitePay];
    const orgIds = [ids.orgA, ids.orgB];
    const bookings = await prisma.booking.findMany({
      where: { suiteId: { in: suiteIds } },
      select: { id: true },
    });
    const bookingIds = bookings.map((b) => b.id);

    if (bookingIds.length > 0) {
      await prisma.invoice.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await prisma.payoutLineItem.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await prisma.refund.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await prisma.payment.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await prisma.bookingStatusHistory.deleteMany({ where: { bookingId: { in: bookingIds } } });
    }
    await prisma.calendarOutboxJob.deleteMany({ where: { suiteId: { in: suiteIds } } });
    await prisma.bookingConflict.deleteMany({ where: { suiteId: { in: suiteIds } } });
    await prisma.resourceAllocation.deleteMany({ where: { suiteId: { in: suiteIds } } });
    await prisma.booking.deleteMany({ where: { suiteId: { in: suiteIds } } });
    await prisma.bookingHold.deleteMany({ where: { suiteId: { in: suiteIds } } });
    await prisma.suite.deleteMany({ where: { id: { in: suiteIds } } });
    await prisma.location.deleteMany({ where: { id: { in: [ids.locA, ids.locB] } } });
    await prisma.partnerMember.deleteMany({ where: { partnerOrgId: { in: orgIds } } });
    await prisma.partnerOrganization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({
      where: { id: { in: [ids.partnerAUser, ids.partnerBUser, ids.customerUser] } },
    });

    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
    }
    await closeBookingEngineRedis();
    await prisma.$disconnect();
  });

  it("30-way concurrent hold storm allows strictly 1 winner with zero overlapping allocations", async () => {
    const { guestStartUtc, guestEndUtc } = slot(10, 2);

    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, idx) =>
        createBookingHold({
          client: prisma,
          suiteId: ids.suiteStorm,
          guestStartUtc,
          guestEndUtc,
          guestCount: 2,
          idempotencyKey: `storm-${runId}-${idx}`,
          userId: ids.customerUser,
          now: T0,
          redisUrl,
        }),
      ),
    );

    const winners = results.filter((r) => r.status === "fulfilled");
    const failures = results.filter((r) => r.status === "rejected");

    expect(winners.length).toBe(1);
    expect(failures.length).toBe(29);
    for (const f of failures) {
      const reason = (f as PromiseRejectedResult).reason;
      expect(reason).toBeInstanceOf(ApiError);
      expect((reason as ApiError).statusCode).toBe(409);
    }

    const activeAllocations = await prisma.resourceAllocation.count({
      where: { suiteId: ids.suiteStorm, status: "ACTIVE" },
    });
    expect(activeAllocations).toBe(1);
  });

  it("rejects 10 concurrent holds encroaching on the 30-min cleaning buffer and accepts exact post-buffer slot", async () => {
    const first = slot(10, 2);
    const hold = await createBookingHold({
      client: prisma,
      suiteId: ids.suiteBuffer,
      guestStartUtc: first.guestStartUtc,
      guestEndUtc: first.guestEndUtc,
      guestCount: 2,
      idempotencyKey: `buf-first-${runId}`,
      userId: ids.customerUser,
      now: T0,
    });
    const { booking } = await createBookingFromHold({
      client: prisma,
      holdId: hold.holdId,
      idempotencyKey: `buf-bk-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Buffer Gast",
      customerEmail: "buffer@test.eigensauna.nl",
      now: T0,
    });
    await confirmBooking({ client: prisma, bookingId: booking.id, now: T0 });

    const overlapStart = new Date(`${SLOT_DAY}T12:00:00.000Z`);
    const overlapEnd = new Date(`${SLOT_DAY}T14:00:00.000Z`);
    const encroachments = await Promise.allSettled(
      Array.from({ length: 10 }, (_, idx) =>
        createBookingHold({
          client: prisma,
          suiteId: ids.suiteBuffer,
          guestStartUtc: overlapStart,
          guestEndUtc: overlapEnd,
          guestCount: 2,
          idempotencyKey: `buf-encroach-${runId}-${idx}`,
          userId: ids.customerUser,
          now: T0,
        }),
      ),
    );
    expect(encroachments.every((r) => r.status === "rejected")).toBe(true);

    const postBuffer = await createBookingHold({
      client: prisma,
      suiteId: ids.suiteBuffer,
      guestStartUtc: new Date(`${SLOT_DAY}T12:30:00.000Z`),
      guestEndUtc: new Date(`${SLOT_DAY}T14:30:00.000Z`),
      guestCount: 2,
      idempotencyKey: `buf-after-${runId}`,
      userId: ids.customerUser,
      now: T0,
    });
    expect(postBuffer.holdId).toBeTruthy();
  });

  it("reaps an expired hold and allows strictly 1 winner from 12 concurrent re-acquisition attempts", async () => {
    const { guestStartUtc, guestEndUtc } = slot(14, 2);

    const firstHold = await createBookingHold({
      client: prisma,
      suiteId: ids.suiteReap,
      guestStartUtc,
      guestEndUtc,
      guestCount: 2,
      idempotencyKey: `reap-initial-${runId}`,
      userId: ids.customerUser,
      now: T0,
    });

    const afterExpiry = new Date(new Date(firstHold.expiresAtUtc).getTime() + 60_000);
    const reaped = await reapExpiredHolds({ client: prisma, now: afterExpiry });
    expect(reaped.expiredHoldCount).toBeGreaterThanOrEqual(1);

    const reacquire = await Promise.allSettled(
      Array.from({ length: 12 }, (_, idx) =>
        createBookingHold({
          client: prisma,
          suiteId: ids.suiteReap,
          guestStartUtc,
          guestEndUtc,
          guestCount: 2,
          idempotencyKey: `reap-win-${runId}-${idx}`,
          userId: ids.customerUser,
          now: afterExpiry,
        }),
      ),
    );

    expect(reacquire.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(reacquire.filter((r) => r.status === "rejected").length).toBe(11);
  });

  it("keeps concurrent payment reconciliation & refund idempotency ledger-exact and blocks over-refunds", async () => {
    const { guestStartUtc, guestEndUtc } = slot(16, 2);
    const hold = await createBookingHold({
      client: prisma,
      suiteId: ids.suitePay,
      guestStartUtc,
      guestEndUtc,
      guestCount: 2,
      idempotencyKey: `pay-hold-${runId}`,
      userId: ids.customerUser,
      now: T0,
    });
    const { booking } = await createBookingFromHold({
      client: prisma,
      holdId: hold.holdId,
      idempotencyKey: `pay-bk-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Payment Chaos",
      customerEmail: "pay-chaos@test.eigensauna.nl",
      now: T0,
    });

    const checkout = await createBookingCheckout({
      client: prisma,
      bookingId: booking.id,
      provider,
      redirectUrl: "https://eigensauna.nl/checkout/return",
      idempotencyKey: `pay-co-${runId}`,
      now: T0,
    });
    provider.setPaymentStatus(checkout.externalPaymentId, "paid", { method: "ideal" });

    // 5 concurrent webhook reconciliations for the exact same payment
    const reconResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        reconcileProviderPayment({
          client: prisma,
          externalPaymentId: checkout.externalPaymentId,
          provider,
          storage,
          now: T0,
        }),
      ),
    );
    expect(reconResults.length).toBe(5);

    const refreshed = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(refreshed.status).toBe("CONFIRMED");
    expect(refreshed.amountPaidCents).toBe(booking.totalCents);

    // Strictly 1 payout revenue line item — zero duplicate ledger entries
    const revenueLines = await prisma.payoutLineItem.findMany({
      where: { bookingId: booking.id, lineType: "BOOKING_NET" },
    });
    expect(revenueLines.length).toBe(1);
    expect(revenueLines[0]?.netCents).toBe(refreshed.partnerNetCents);

    // 5 concurrent partial refunds with the same idempotencyKey -> strictly 1 refund record
    const refundKey = `refund-idem-${runId}`;
    await Promise.all(
      Array.from({ length: 5 }, () =>
        refundBookingPayment({
          client: prisma,
          bookingId: booking.id,
          amountCents: 5000,
          reason: "Partial goodwill refund",
          idempotencyKey: refundKey,
          provider,
          storage,
        }),
      ),
    );

    const refunds = await prisma.refund.findMany({
      where: { paymentId: checkout.paymentId },
    });
    expect(refunds.length).toBe(1);
    expect(refunds[0]?.amountCents).toBe(5000);

    // Attempting to refund more than remaining balance is strictly blocked
    await expect(
      refundBookingPayment({
        client: prisma,
        bookingId: booking.id,
        amountCents: booking.totalCents - 5000 + 1,
        reason: "Over-refund attempt",
        idempotencyKey: `refund-over-${runId}`,
        provider,
        storage,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("enforces strict cross-tenant partner isolation and privilege boundaries", async () => {
    const partnerA = await loadAuthPrincipalByUserId(ids.partnerAUser, prisma);
    const customer = await loadAuthPrincipalByUserId(ids.customerUser, prisma);

    await expect(getAdminPlatformSummary(null, { client: prisma })).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });

    await expect(getAdminPlatformSummary(customer, { client: prisma })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    await expect(
      getPartnerOrganizationForPrincipal(customer, ids.orgA, { client: prisma }),
    ).rejects.toMatchObject({
      statusCode: 403,
    });

    const ownOrg = await getPartnerOrganizationForPrincipal(partnerA, ids.orgA, {
      client: prisma,
    });
    expect(ownOrg?.id).toBe(ids.orgA);

    await expect(
      getPartnerOrganizationForPrincipal(partnerA, ids.orgB, { client: prisma }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "TENANT_ISOLATION_VIOLATION",
    });
  });

  it("verifies live Redis health and atomic sliding-window rate-limit counter", async () => {
    const health = await checkRedisHealth(redisUrl);
    expect(health.connected).toBe(true);
    expect(health.latencyMs).not.toBeNull();

    const uniqueKey = `phase10-test:${runId}:${Date.now()}`;
    const c1 = await incrementRedisRateLimitWindow({ redisUrl, key: uniqueKey, windowMs: 10_000 });
    const c2 = await incrementRedisRateLimitWindow({ redisUrl, key: uniqueKey, windowMs: 10_000 });
    const c3 = await incrementRedisRateLimitWindow({ redisUrl, key: uniqueKey, windowMs: 10_000 });

    expect(c1?.count).toBe(1);
    expect(c2?.count).toBe(2);
    expect(c3?.count).toBe(3);
  });
});
