import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelBooking,
  closeBookingEngineRedis,
  confirmBooking,
  createBookingFromHold,
  createBookingHold,
  createManualBlock,
  getSuiteAvailability,
  reapExpiredHolds,
  releaseBookingHold,
  releaseManualBlock,
  rescheduleBooking,
} from "@privesauna/booking-engine";
import { createPrismaClient } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";

const prisma = createPrismaClient(databaseUrl);
const runId = crypto.randomBytes(4).toString("hex");

const ids = {
  partnerAlphaUser: `be_pa_${runId}`,
  partnerBetaUser: `be_pb_${runId}`,
  customerUser: `be_cust_${runId}`,
  orgAlpha: `be_org_a_${runId}`,
  orgBeta: `be_org_b_${runId}`,
  location: `be_loc_${runId}`,
  suiteA: `be_suite_a_${runId}`,
  suiteB: `be_suite_b_${runId}`,
  suiteCalStale: `be_suite_cal_${runId}`,
  suiteDst: `be_suite_dst_${runId}`,
};

async function createStandardSuite(suiteId: string, slug: string, options?: { open?: string; close?: string }) {
  const suite = await prisma.suite.create({
    data: {
      id: suiteId,
      locationId: ids.location,
      slug,
      name: `Test Suite ${slug}`,
      minGuests: 1,
      maxGuests: 6,
      includedGuests: 2,
      basePriceCents: 12000,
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

  await prisma.suiteDurationOption.createMany({
    data: [
      {
        suiteId: suite.id,
        durationMins: 120,
        priceCents: 12000,
        includedGuests: 2,
        extraGuestPriceCents: 2500,
        isActive: true,
      },
      {
        suiteId: suite.id,
        durationMins: 180,
        priceCents: 16500,
        includedGuests: 2,
        extraGuestPriceCents: 2500,
        isActive: true,
      },
    ],
  });

  const open = options?.open ?? "09:00";
  const close = options?.close ?? "23:00";
  await prisma.suiteWeeklySchedule.createMany({
    data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
      suiteId: suite.id,
      dayOfWeek,
      isClosed: false,
      openLocalTime: open,
      closeLocalTime: close,
    })),
  });

  return suite;
}

describe("Booking Engine — PostgreSQL GiST Concurrency, Buffers, Holds, Lifecycle & DST (integration)", () => {
  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        {
          id: ids.partnerAlphaUser,
          email: `be-pa-${runId}@example.test`,
          name: "BE Partner Alpha",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.partnerBetaUser,
          email: `be-pb-${runId}@example.test`,
          name: "BE Partner Beta",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.customerUser,
          email: `be-cust-${runId}@example.test`,
          name: "BE Customer",
          platformRole: "CUSTOMER",
        },
      ],
    });

    await prisma.partnerOrganization.createMany({
      data: [
        {
          id: ids.orgAlpha,
          slug: `be-org-a-${runId}`,
          legalName: "BE Org Alpha B.V.",
          tradeName: "BE Org Alpha",
          status: "ACTIVE",
        },
        {
          id: ids.orgBeta,
          slug: `be-org-b-${runId}`,
          legalName: "BE Org Beta B.V.",
          tradeName: "BE Org Beta",
          status: "ACTIVE",
        },
      ],
    });

    await prisma.location.create({
      data: {
        id: ids.location,
        partnerOrgId: ids.orgAlpha,
        slug: `be-loc-${runId}`,
        name: "EigenSauna Integration Test Locatie",
        status: "ACTIVE",
        addressLine1: "Teststraat 10",
        postcode: "3511 AA",
        city: "Utrecht",
        countryCode: "NL",
        timezone: "Europe/Amsterdam",
        cancellationPolicyType: "MODERATE",
      },
    });

    await createStandardSuite(ids.suiteA, `suite-a-${runId}`);
    await createStandardSuite(ids.suiteB, `suite-b-${runId}`);
    await createStandardSuite(ids.suiteCalStale, `suite-cal-${runId}`);
    await createStandardSuite(ids.suiteDst, `suite-dst-${runId}`, {
      open: "00:00",
      close: "23:00",
    });

    // Attach a stale external calendar connection to suiteCalStale
    await prisma.calendarConnection.create({
      data: {
        partnerOrgId: ids.orgAlpha,
        suiteId: ids.suiteCalStale,
        provider: "GOOGLE",
        accessMode: "READ_WRITE",
        externalCalendarName: `cal-${runId}`,
        healthStatus: "HEALTHY",
        lastSyncedAt: new Date("2027-01-10T08:00:00Z"), // will be > 30m old relative to test `now`
      },
    });
  });

  afterAll(async () => {
    await closeBookingEngineRedis();
    const suiteIds = [ids.suiteA, ids.suiteB, ids.suiteCalStale, ids.suiteDst];
    await prisma.$executeRaw`
      DELETE FROM "resource_allocations" WHERE "suite_id" = ANY(${suiteIds}::text[])
    `;
    await prisma.booking.deleteMany({
      where: { partnerOrgId: { in: [ids.orgAlpha, ids.orgBeta] } },
    });
    await prisma.bookingHold.deleteMany({
      where: { suiteId: { in: suiteIds } },
    });
    await prisma.partnerOrganization.deleteMany({
      where: { id: { in: [ids.orgAlpha, ids.orgBeta] } },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [ids.partnerAlphaUser, ids.partnerBetaUser, ids.customerUser] },
      },
    });
    await prisma.$disconnect();
  });

  it("20-way parallel hold race on identical slot: exact 1 wins, 19 get 409 SLOT_UNAVAILABLE, 1 ACTIVE allocation in DB", async () => {
    const now = new Date("2027-01-10T09:00:00Z");
    const start = new Date("2027-01-15T10:00:00Z"); // 11:00 CET
    const end = new Date("2027-01-15T12:00:00Z"); // 13:00 CET (+30m cleaning => 12:30Z)

    const attempts = Array.from({ length: 20 }, (_, i) =>
      createBookingHold({
        suiteId: ids.suiteA,
        guestStartUtc: start,
        guestEndUtc: end,
        guestCount: 2,
        idempotencyKey: `race20-${runId}-${i}-${crypto.randomUUID()}`,
        userId: ids.customerUser,
        now,
        client: prisma,
      }),
    );

    const settled = await Promise.allSettled(attempts);
    const successes = settled.filter((r) => r.status === "fulfilled");
    const failures = settled.filter((r) => r.status === "rejected");

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(19);

    for (const fail of failures) {
      expect(fail.status).toBe("rejected");
      if (fail.status === "rejected") {
        expect(fail.reason).toBeInstanceOf(ApiError);
        const err = fail.reason as ApiError;
        expect(err.statusCode).toBe(409);
        expect(err.code).toBe("SLOT_UNAVAILABLE");
      }
    }

    const activeCount = await prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*)::bigint AS cnt
      FROM "resource_allocations"
      WHERE "suite_id" = ${ids.suiteA}
        AND "status" = 'ACTIVE'::"AllocationStatus"
        AND "occupied_range" && tstzrange(${start}::timestamptz, ${end}::timestamptz, '[)')
    `;
    expect(Number(activeCount[0]?.cnt)).toBe(1);
  });

  it("enforces cleaning buffer overlap in Postgres GiST and allows exact touching [) slot", async () => {
    const now = new Date("2027-01-10T09:00:00Z");
    // Prior test holds 10:00Z–12:00Z with 30m cleaning => occupied [10:00Z, 12:30Z).
    // Attempt 12:00Z–14:00Z must collide with the 30m cleaning buffer!
    await expect(
      createBookingHold({
        suiteId: ids.suiteA,
        guestStartUtc: new Date("2027-01-15T12:00:00Z"),
        guestEndUtc: new Date("2027-01-15T14:00:00Z"),
        guestCount: 2,
        idempotencyKey: `buf-overlap-${runId}`,
        userId: ids.customerUser,
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SLOT_UNAVAILABLE" });

    // Exact touching slot 12:30Z–14:30Z MUST succeed!
    const touching = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-15T12:30:00Z"),
      guestEndUtc: new Date("2027-01-15T14:30:00Z"),
      guestCount: 2,
      idempotencyKey: `buf-touch-${runId}`,
      userId: ids.customerUser,
      now,
      client: prisma,
    });
    expect(touching.holdId).toBeTruthy();

    // Idempotent replay with same key returns same holdId without error
    const replay = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-15T12:30:00Z"),
      guestEndUtc: new Date("2027-01-15T14:30:00Z"),
      guestCount: 2,
      idempotencyKey: `buf-touch-${runId}`,
      userId: ids.customerUser,
      now,
      client: prisma,
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.holdId).toBe(touching.holdId);

    // Clean up this hold for subsequent tests
    await releaseBookingHold({
      holdId: touching.holdId,
      actorUserId: ids.customerUser,
      now,
      client: prisma,
    });
  });

  it("allows parallel holds on two different suites in the same location at the exact same time", async () => {
    const now = new Date("2027-01-10T09:00:00Z");
    const start = new Date("2027-01-16T10:00:00Z");
    const end = new Date("2027-01-16T12:00:00Z");

    const [holdA, holdB] = await Promise.all([
      createBookingHold({
        suiteId: ids.suiteA,
        guestStartUtc: start,
        guestEndUtc: end,
        guestCount: 2,
        idempotencyKey: `multi-suite-a-${runId}`,
        userId: ids.customerUser,
        now,
        client: prisma,
      }),
      createBookingHold({
        suiteId: ids.suiteB,
        guestStartUtc: start,
        guestEndUtc: end,
        guestCount: 2,
        idempotencyKey: `multi-suite-b-${runId}`,
        userId: ids.customerUser,
        now,
        client: prisma,
      }),
    ]);

    expect(holdA.suiteId).toBe(ids.suiteA);
    expect(holdB.suiteId).toBe(ids.suiteB);
  });

  it("lazy-expires stale holds under 10-way concurrent reclaim race and BullMQ reaper cleans remaining expired holds", async () => {
    const t0 = new Date("2027-01-10T09:00:00Z");
    const start = new Date("2027-01-17T10:00:00Z");
    const end = new Date("2027-01-17T12:00:00Z");

    // Create initial hold at t0 (expires at t0 + 12m = 09:12:00Z)
    const initialHold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: start,
      guestEndUtc: end,
      guestCount: 2,
      idempotencyKey: `stale-initial-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });

    // Also create a second hold on suiteB that will be reaped by the BullMQ reaper
    await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: start,
      guestEndUtc: end,
      guestCount: 2,
      idempotencyKey: `stale-reaper-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });

    // Advance clock past TTL (09:15:00Z > 09:12:00Z): 10 callers race to reclaim suiteA's slot!
    const tAfterExpiry = new Date("2027-01-10T09:15:00Z");
    const reclaimRace = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        createBookingHold({
          suiteId: ids.suiteA,
          guestStartUtc: start,
          guestEndUtc: end,
          guestCount: 2,
          idempotencyKey: `stale-reclaim-${runId}-${i}`,
          userId: ids.customerUser,
          now: tAfterExpiry,
          client: prisma,
        }),
      ),
    );

    const winners = reclaimRace.filter((r) => r.status === "fulfilled");
    const losers = reclaimRace.filter((r) => r.status === "rejected");
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(9);

    // Original hold must now be marked EXPIRED
    const origRow = await prisma.bookingHold.findUnique({
      where: { id: initialHold.holdId },
    });
    expect(origRow?.status).toBe("EXPIRED");

    // Run BullMQ reaper function to reap suiteB's stale hold + update suite_daily_availability
    const reaped = await reapExpiredHolds({ now: tAfterExpiry, client: prisma });
    expect(reaped.expiredHoldCount).toBeGreaterThanOrEqual(1);
    expect(reaped.refreshedSuiteDates).toBeGreaterThanOrEqual(1);
  });

  it("executes Hold -> Booking -> Confirm -> Cancel and reopens the slot immediately", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const start = new Date("2027-01-20T10:00:00Z");
    const end = new Date("2027-01-20T12:00:00Z");

    const hold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: start,
      guestEndUtc: end,
      guestCount: 3,
      idempotencyKey: `lifecycle-hold-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });

    const created = await createBookingFromHold({
      holdId: hold.holdId,
      idempotencyKey: `lifecycle-book-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Sanne de Vries",
      customerEmail: "sanne@example.test",
      now: new Date("2027-01-10T10:11:00Z"), // triggers checkout extension capped at 15m (10:15:00Z)
      client: prisma,
    });

    expect(created.booking.status).toBe("PENDING_PAYMENT");
    expect(created.booking.bookingNumber).toMatch(/^ES-\d{4}-[A-Z0-9]{6}$/);
    expect(created.booking.totalCents).toBe(14500); // 12000 + 1 extra guest (2500)
    expect(new Date(created.holdExpiresAtUtc).getTime()).toBeLessThanOrEqual(
      new Date(hold.maxExpiresAtUtc).getTime(),
    );

    const confirmed = await confirmBooking({
      bookingId: created.booking.id,
      now: new Date("2027-01-10T10:12:00Z"),
      client: prisma,
    });
    expect(confirmed.outcome).toBe("CONFIRMED");
    expect(confirmed.booking.status).toBe("CONFIRMED");

    // Idempotent second confirmation call
    const confirmedAgain = await confirmBooking({
      bookingId: created.booking.id,
      now: new Date("2027-01-10T10:12:05Z"),
      client: prisma,
    });
    expect(confirmedAgain.outcome).toBe("ALREADY_CONFIRMED");

    // Cancel well in advance (>48h MODERATE -> FULL refund)
    const cancelled = await cancelBooking({
      bookingId: created.booking.id,
      cancelledBy: "CUSTOMER",
      actorUserId: ids.customerUser,
      reason: "Plannen gewijzigd",
      now: new Date("2027-01-11T10:00:00Z"),
      client: prisma,
    });
    expect(cancelled.booking.status).toBe("CANCELLED_BY_CUSTOMER");
    expect(cancelled.refundDecision.tier).toBe("FULL");
    expect(cancelled.refundDecision.refundableCents).toBe(14500);

    // Slot is immediately re-bookable!
    const rebookedHold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: start,
      guestEndUtc: end,
      guestCount: 2,
      idempotencyKey: `lifecycle-rebook-${runId}`,
      userId: ids.customerUser,
      now: new Date("2027-01-11T10:01:00Z"),
      client: prisma,
    });
    expect(rebookedHold.holdId).toBeTruthy();
  });

  it("handles late payment confirmation safely: re-acquires when free, returns CONFLICT_REQUIRES_REFUND without double-booking when taken", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");

    // Scenario A: Hold expires, slot stays free -> late payment re-acquires cleanly!
    const holdA = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: new Date("2027-01-21T10:00:00Z"),
      guestEndUtc: new Date("2027-01-21T12:00:00Z"),
      guestCount: 2,
      idempotencyKey: `late-free-hold-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    const bookA = await createBookingFromHold({
      holdId: holdA.holdId,
      idempotencyKey: `late-free-book-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Late Free",
      customerEmail: "late-free@example.test",
      now: t0,
      client: prisma,
    });

    // Expire hold via reaper at t0 + 20m
    const tLate = new Date("2027-01-10T10:20:00Z");
    await reapExpiredHolds({ now: tLate, client: prisma });

    const lateConfirmFree = await confirmBooking({
      bookingId: bookA.booking.id,
      now: tLate,
      client: prisma,
    });
    expect(lateConfirmFree.outcome).toBe("CONFIRMED_LATE_REACQUIRED");
    expect(lateConfirmFree.booking.status).toBe("CONFIRMED");

    // Scenario B: Hold expires, another customer claims the slot -> late payment returns CONFLICT_REQUIRES_REFUND!
    const slotStart = new Date("2027-01-22T10:00:00Z");
    const slotEnd = new Date("2027-01-22T12:00:00Z");

    const holdB1 = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: slotStart,
      guestEndUtc: slotEnd,
      guestCount: 2,
      idempotencyKey: `late-conflict-hold1-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    const bookB1 = await createBookingFromHold({
      holdId: holdB1.holdId,
      idempotencyKey: `late-conflict-book1-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Late Conflict 1",
      customerEmail: "late1@example.test",
      now: t0,
      client: prisma,
    });

    // Reap holdB1, then Customer 2 books & confirms the slot!
    await reapExpiredHolds({ now: tLate, client: prisma });
    const holdB2 = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: slotStart,
      guestEndUtc: slotEnd,
      guestCount: 2,
      idempotencyKey: `late-conflict-hold2-${runId}`,
      userId: ids.customerUser,
      now: tLate,
      client: prisma,
    });
    const bookB2 = await createBookingFromHold({
      holdId: holdB2.holdId,
      idempotencyKey: `late-conflict-book2-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Winner Customer 2",
      customerEmail: "winner2@example.test",
      now: tLate,
      client: prisma,
    });
    await confirmBooking({ bookingId: bookB2.booking.id, now: tLate, client: prisma });

    // Now late webhook arrives for bookB1!
    const lateConflict = await confirmBooking({
      bookingId: bookB1.booking.id,
      now: new Date("2027-01-10T10:21:00Z"),
      client: prisma,
    });
    expect(lateConflict.outcome).toBe("CONFLICT_REQUIRES_REFUND");
    expect(lateConflict.booking.status).toBe("EXPIRED");
  });

  it("reschedules atomically: succeeds on free target slot and preserves original slot on collision", async () => {
    const t0 = new Date("2027-01-10T11:00:00Z");

    // Booking 1: 2027-01-25 10:00Z–12:00Z on suiteA
    const h1 = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-25T10:00:00Z"),
      guestEndUtc: new Date("2027-01-25T12:00:00Z"),
      guestCount: 2,
      idempotencyKey: `resch-h1-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    const b1 = await createBookingFromHold({
      holdId: h1.holdId,
      idempotencyKey: `resch-b1-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Reschedule Guest",
      customerEmail: "resch@example.test",
      now: t0,
      client: prisma,
    });
    await confirmBooking({ bookingId: b1.booking.id, now: t0, client: prisma });

    // Booking 2 (occupies 14:00Z–16:00Z on suiteA)
    const h2 = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-25T14:00:00Z"),
      guestEndUtc: new Date("2027-01-25T16:00:00Z"),
      guestCount: 2,
      idempotencyKey: `resch-h2-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    const b2 = await createBookingFromHold({
      holdId: h2.holdId,
      idempotencyKey: `resch-b2-${runId}`,
      customerUserId: ids.customerUser,
      customerName: "Blocker Guest",
      customerEmail: "blocker@example.test",
      now: t0,
      client: prisma,
    });
    await confirmBooking({ bookingId: b2.booking.id, now: t0, client: prisma });

    // Attempt colliding reschedule of b1 onto b2's slot -> 409 SLOT_UNAVAILABLE, original slot MUST remain intact!
    await expect(
      rescheduleBooking({
        bookingId: b1.booking.id,
        newGuestStartUtc: new Date("2027-01-25T14:00:00Z"),
        newGuestEndUtc: new Date("2027-01-25T16:00:00Z"),
        actorRole: "CUSTOMER",
        actorUserId: ids.customerUser,
        now: t0,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SLOT_UNAVAILABLE" });

    // Verify b1 still holds its original 10:00Z–12:00Z slot
    const b1Check = await prisma.booking.findUnique({ where: { id: b1.booking.id } });
    expect(b1Check?.guestStartUtc.toISOString()).toBe("2027-01-25T10:00:00.000Z");

    // Now reschedule b1 onto a free slot (17:00Z–19:00Z on suiteB) -> succeeds & frees old 10:00Z slot!
    const moved = await rescheduleBooking({
      bookingId: b1.booking.id,
      newSuiteId: ids.suiteB,
      newGuestStartUtc: new Date("2027-01-25T17:00:00Z"),
      newGuestEndUtc: new Date("2027-01-25T19:00:00Z"),
      actorRole: "CUSTOMER",
      actorUserId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    expect(moved.booking.suiteId).toBe(ids.suiteB);
    expect(moved.booking.guestStartUtc).toBe("2027-01-25T17:00:00.000Z");

    // Old slot 10:00Z–12:00Z on suiteA is now free!
    const freedHold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-25T10:00:00Z"),
      guestEndUtc: new Date("2027-01-25T12:00:00Z"),
      guestCount: 2,
      idempotencyKey: `resch-freed-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    expect(freedHold.holdId).toBeTruthy();
  });

  it("enforces manual partner block tenant isolation, GiST protection, and release", async () => {
    const t0 = new Date("2027-01-10T11:00:00Z");
    const blockStart = new Date("2027-01-28T10:00:00Z");
    const blockEnd = new Date("2027-01-28T13:00:00Z");

    // Wrong partner org -> 403 FORBIDDEN
    await expect(
      createManualBlock({
        suiteId: ids.suiteA,
        partnerOrgId: ids.orgBeta,
        actorUserId: ids.partnerBetaUser,
        startUtc: blockStart,
        endUtc: blockEnd,
        reason: "Unauthorized attempt",
        now: t0,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    // Authorized partner org creates block -> blocks customer holds
    const block = await createManualBlock({
      suiteId: ids.suiteA,
      partnerOrgId: ids.orgAlpha,
      actorUserId: ids.partnerAlphaUser,
      startUtc: blockStart,
      endUtc: blockEnd,
      reason: "Periodiek onderhoud stoomcabine",
      now: t0,
      client: prisma,
    });

    await expect(
      createBookingHold({
        suiteId: ids.suiteA,
        guestStartUtc: new Date("2027-01-28T10:30:00Z"),
        guestEndUtc: new Date("2027-01-28T12:30:00Z"),
        guestCount: 2,
        idempotencyKey: `blocked-hold-${runId}`,
        userId: ids.customerUser,
        now: t0,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SLOT_UNAVAILABLE" });

    // Release block -> customer hold succeeds!
    const released = await releaseManualBlock({
      allocationId: block.allocationId,
      partnerOrgId: ids.orgAlpha,
      now: t0,
      client: prisma,
    });
    expect(released.released).toBe(true);

    const holdAfterRelease = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-28T10:30:00Z"),
      guestEndUtc: new Date("2027-01-28T12:30:00Z"),
      guestCount: 2,
      idempotencyKey: `unblocked-hold-${runId}`,
      userId: ids.customerUser,
      now: t0,
      client: prisma,
    });
    expect(holdAfterRelease.holdId).toBeTruthy();
  });

  it("fails closed when external calendar sync is stale (>30m)", async () => {
    // Connection lastSyncedAt = 2027-01-10T08:00:00Z; now = 09:00:00Z (60m stale > 30m!)
    const now = new Date("2027-01-10T09:00:00Z");

    const avail = await getSuiteAvailability({
      suiteId: ids.suiteCalStale,
      localDate: "2027-01-20",
      durationMins: 120,
      now,
      client: prisma,
    });
    expect(avail.bookable).toBe(false);
    expect(avail.unavailableReason).toBe("CALENDAR_SYNC_UNHEALTHY");
    expect(avail.slots).toHaveLength(0);

    await expect(
      createBookingHold({
        suiteId: ids.suiteCalStale,
        guestStartUtc: new Date("2027-01-20T10:00:00Z"),
        guestEndUtc: new Date("2027-01-20T12:00:00Z"),
        guestCount: 2,
        idempotencyKey: `stale-cal-hold-${runId}`,
        userId: ids.customerUser,
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: "CALENDAR_UNAVAILABLE" });
  });

  it("handles real Postgres availability & holds across Europe/Amsterdam DST spring-forward and fall-back", async () => {
    // Spring-forward: 2026-03-29 (02:00 jumps to 03:00 CEST)
    const nowSpring = new Date("2026-03-28T12:00:00Z");
    const holdSpring = await createBookingHold({
      suiteId: ids.suiteDst,
      guestStartUtc: new Date("2026-03-29T00:00:00Z"), // 01:00 CET
      guestEndUtc: new Date("2026-03-29T02:00:00Z"), // 04:00 CEST (exact 120 real mins)
      guestCount: 2,
      idempotencyKey: `dst-spring-${runId}`,
      userId: ids.customerUser,
      now: nowSpring,
      client: prisma,
    });
    // Effective end includes 30m cleaning => 02:30Z (04:30 CEST)
    expect(holdSpring.effectiveEndUtc).toBe("2026-03-29T02:30:00.000Z");

    const springAvail = await getSuiteAvailability({
      suiteId: ids.suiteDst,
      localDate: "2026-03-29",
      durationMins: 120,
      now: nowSpring,
      client: prisma,
    });
    // 04:00 CEST (02:00Z) must be blocked by cleaning buffer, 04:30 CEST (02:30Z) must be free!
    expect(springAvail.slots.some((s) => s.startUtc === "2026-03-29T02:00:00.000Z")).toBe(false);
    expect(springAvail.slots.some((s) => s.startUtc === "2026-03-29T02:30:00.000Z")).toBe(true);

    // Fall-back: 2026-10-25 (02:00–03:00 repeats)
    const nowFall = new Date("2026-10-24T12:00:00Z");
    // Hold the first 02:00 (CEST = 00:00Z) to 03:00 CET (02:00Z)
    await createBookingHold({
      suiteId: ids.suiteDst,
      guestStartUtc: new Date("2026-10-25T00:00:00Z"),
      guestEndUtc: new Date("2026-10-25T02:00:00Z"),
      guestCount: 2,
      idempotencyKey: `dst-fall-${runId}`,
      userId: ids.customerUser,
      now: nowFall,
      client: prisma,
    });

    // The repeated 02:00 CET (01:00Z) overlaps [00:00Z, 02:30Z) -> must fail with 409!
    await expect(
      createBookingHold({
        suiteId: ids.suiteDst,
        guestStartUtc: new Date("2026-10-25T01:00:00Z"),
        guestEndUtc: new Date("2026-10-25T03:00:00Z"),
        guestCount: 2,
        idempotencyKey: `dst-fall-overlap-${runId}`,
        userId: ids.customerUser,
        now: nowFall,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SLOT_UNAVAILABLE" });

    // Next touching slot 03:30 CET (02:30Z) MUST succeed!
    const fallNext = await createBookingHold({
      suiteId: ids.suiteDst,
      guestStartUtc: new Date("2026-10-25T02:30:00Z"),
      guestEndUtc: new Date("2026-10-25T04:30:00Z"),
      guestCount: 2,
      idempotencyKey: `dst-fall-next-${runId}`,
      userId: ids.customerUser,
      now: nowFall,
      client: prisma,
    });
    expect(fallNext.holdId).toBeTruthy();
  });

  it("blocks unauthorized hold release/conversion, protects pending bookings from hold release, and rejects out-of-range availability durations", async () => {
    const now = new Date("2027-01-10T09:00:00Z");
    const guestToken = `guest_tok_${runId}_secret`;
    const hold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-29T10:00:00Z"),
      guestEndUtc: new Date("2027-01-29T12:00:00Z"),
      guestCount: 2,
      idempotencyKey: `sec-guest-hold-${runId}`,
      sessionToken: guestToken,
      now,
      client: prisma,
    });

    // Anonymous caller without sessionToken cannot release or hijack guest hold
    await expect(
      releaseBookingHold({
        holdId: hold.holdId,
        actorUserId: null,
        sessionToken: null,
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      createBookingFromHold({
        holdId: hold.holdId,
        idempotencyKey: `sec-hijack-${runId}`,
        customerUserId: null,
        sessionToken: null,
        customerName: "Aanvaller",
        customerEmail: "attacker@example.test",
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    // Legitimate guest converts hold into PENDING_PAYMENT booking
    const bookingKey = `book-${hold.holdId}`;
    const created = await createBookingFromHold({
      holdId: hold.holdId,
      idempotencyKey: bookingKey,
      customerUserId: null,
      sessionToken: guestToken,
      customerName: "Echte Gast",
      customerEmail: "gast@example.test",
      now,
      client: prisma,
    });
    expect(created.booking.status).toBe("PENDING_PAYMENT");

    // Replaying the predictable idempotencyKey without the sessionToken must still be 403
    await expect(
      createBookingFromHold({
        holdId: hold.holdId,
        idempotencyKey: bookingKey,
        customerUserId: null,
        sessionToken: null,
        customerName: "Aanvaller",
        customerEmail: "attacker@example.test",
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    // Releasing a hold already linked to a PENDING_PAYMENT booking must fail with 409
    await expect(
      releaseBookingHold({
        holdId: hold.holdId,
        actorUserId: null,
        sessionToken: guestToken,
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

    // Out-of-range duration on getSuiteAvailability must fail with 400 VALIDATION_ERROR
    await expect(
      getSuiteAvailability({
        suiteId: ids.suiteA,
        localDate: "2027-01-29",
        durationMins: 30,
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });
  });
});
