import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelBooking,
  closeBookingEngineRedis,
  confirmBooking,
  createBookingFromHold,
  createBookingHold,
  createManualBooking,
  expirePendingBooking,
  getSuiteAvailability,
  rescheduleBooking,
} from "@privesauna/booking-engine";
import {
  CalendarProviderError,
  connectIcalCalendar,
  connectOAuthCalendar,
  evaluateStaleConnections,
  processCalendarOutboxJob,
  renewExpiringWebhooks,
  replayDeadLetterOutboxJob,
  resolveBookingConflict,
  sweepPendingCalendarOutbox,
  syncInboundConnection,
  type CalendarProviderAdapter,
  type InboundSyncResult,
  type NormalizedExternalEvent,
  type OutboundBookingPayload,
} from "@privesauna/calendar-sync";
import { createPrismaClient } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";

const prisma = createPrismaClient(databaseUrl);
const runId = crypto.randomBytes(4).toString("hex");

const ids = {
  partnerUser: `cs_pu_${runId}`,
  adminUser: `cs_ad_${runId}`,
  customerUser: `cs_cu_${runId}`,
  org: `cs_org_${runId}`,
  location: `cs_loc_${runId}`,
  suiteA: `cs_suite_a_${runId}`,
  suiteB: `cs_suite_b_${runId}`,
};

class MockReadWriteAdapter implements CalendarProviderAdapter {
  public readonly provider: "GOOGLE" | "MICROSOFT";
  public readonly accessMode = "READ_WRITE" as const;
  public nextPull: () => Promise<InboundSyncResult> = async () => ({
    events: [],
    nextCursor: "cur_1",
    isFullSnapshot: false,
  });
  public nextFullReconcile: () => Promise<InboundSyncResult> = async () => ({
    events: [],
    nextCursor: "cur_full_1",
    isFullSnapshot: true,
  });
  public createdBookings: OutboundBookingPayload[] = [];
  public updatedBookings: Array<{ externalEventId: string; booking: OutboundBookingPayload }> = [];
  public deletedEventIds: string[] = [];
  public failOutboundError: Error | null = null;
  public renewCalls = 0;

  constructor(provider: "GOOGLE" | "MICROSOFT" = "GOOGLE") {
    this.provider = provider;
  }

  async pullChanges(): Promise<InboundSyncResult> {
    return this.nextPull();
  }

  async fullReconcile(): Promise<InboundSyncResult> {
    return this.nextFullReconcile();
  }

  async createEvent(_conn: unknown, booking: OutboundBookingPayload) {
    if (this.failOutboundError) throw this.failOutboundError;
    this.createdBookings.push(booking);
    return { externalEventId: `ext_${booking.bookingId}`, etag: '"e1"' };
  }

  async updateEvent(_conn: unknown, externalEventId: string, booking: OutboundBookingPayload) {
    if (this.failOutboundError) throw this.failOutboundError;
    this.updatedBookings.push({ externalEventId, booking });
    return { etag: '"e2"' };
  }

  async deleteEvent(_conn: unknown, externalEventId: string) {
    if (this.failOutboundError) throw this.failOutboundError;
    this.deletedEventIds.push(externalEventId);
  }

  async renewWebhook(_conn: unknown, _url: string, options?: { now?: Date }) {
    this.renewCalls += 1;
    const now = options?.now ?? new Date();
    return {
      channelId: `renewed_${this.provider}_${runId}_${this.renewCalls}`,
      resourceId: `res_renewed_${runId}`,
      secret: "renewed_secret",
      expiresAt: new Date(now.getTime() + 4200 * 60_000),
    };
  }
}

async function seedSuite(suiteId: string, slug: string) {
  await prisma.suite.create({
    data: {
      id: suiteId,
      locationId: ids.location,
      slug,
      name: `Calendar Suite ${slug}`,
      minGuests: 1,
      maxGuests: 4,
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

describe("Phase 4 — Booking & Calendar 12-Scenario Integration Matrix (Real PostgreSQL)", () => {
  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        {
          id: ids.partnerUser,
          email: `partner-${runId}@eigensauna.test`,
          name: "Partner Test",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
        {
          id: ids.adminUser,
          email: `admin-${runId}@eigensauna.test`,
          name: "Admin Test",
          platformRole: "SUPER_ADMIN",
          emailVerified: true,
        },
        {
          id: ids.customerUser,
          email: `customer-${runId}@eigensauna.test`,
          name: "Anouk Bakker",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
      ],
    });

    await prisma.partnerOrganization.create({
      data: {
        id: ids.org,
        slug: `cs-org-${runId}`,
        legalName: "EigenSauna Calendar Test B.V.",
        tradeName: "Wellness Utrecht",
        status: "ACTIVE",
      },
    });

    await prisma.partnerMember.create({
      data: {
        partnerOrgId: ids.org,
        userId: ids.partnerUser,
        role: "OWNER",
      },
    });

    await prisma.location.create({
      data: {
        id: ids.location,
        partnerOrgId: ids.org,
        slug: `cs-loc-${runId}`,
        name: "Wellness Utrecht Centrum",
        status: "ACTIVE",
        addressLine1: "Oudegracht 10",
        postcode: "3511 AB",
        city: "Utrecht",
        timezone: "Europe/Amsterdam",
        cancellationPolicyType: "MODERATE",
      },
    });

    await seedSuite(ids.suiteA, `suite-a-${runId}`);
    await seedSuite(ids.suiteB, `suite-b-${runId}`);
  });

  afterAll(async () => {
    await prisma.bookingConflict.deleteMany({
      where: { suiteId: { in: [ids.suiteA, ids.suiteB] } },
    });
    await prisma.calendarOutboxJob.deleteMany({
      where: { suiteId: { in: [ids.suiteA, ids.suiteB] } },
    });
    await prisma.calendarConnection.deleteMany({
      where: { partnerOrgId: ids.org },
    });
    await prisma.resourceAllocation.deleteMany({
      where: { suiteId: { in: [ids.suiteA, ids.suiteB] } },
    });
    await prisma.booking.deleteMany({ where: { partnerOrgId: ids.org } });
    await prisma.bookingHold.deleteMany({
      where: { suiteId: { in: [ids.suiteA, ids.suiteB] } },
    });
    await prisma.location.deleteMany({ where: { id: ids.location } });
    await prisma.partnerOrganization.deleteMany({ where: { id: ids.org } });
    await prisma.user.deleteMany({
      where: { id: { in: [ids.partnerUser, ids.adminUser, ids.customerUser] } },
    });
    await closeBookingEngineRedis();
    await prisma.$disconnect();
  });

  it("Scenarios 1 & 11: Concurrent holds on same suite reject losers (409), while two suites in same location succeed in parallel", async () => {
    const now = new Date("2026-12-10T08:00:00.000Z");
    const start = new Date("2026-12-12T10:00:00.000Z");
    const end = new Date("2026-12-12T12:00:00.000Z");

    const sameSuiteRace = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        createBookingHold({
          suiteId: ids.suiteA,
          guestStartUtc: start,
          guestEndUtc: end,
          guestCount: 2,
          idempotencyKey: `s1-${runId}-${i}`,
          now,
          client: prisma,
        }),
      ),
    );
    const winners = sameSuiteRace.filter((r) => r.status === "fulfilled");
    const conflicts = sameSuiteRace.filter(
      (r) =>
        r.status === "rejected" &&
        r.reason instanceof ApiError &&
        r.reason.statusCode === 409,
    );
    expect(winners).toHaveLength(1);
    expect(conflicts).toHaveLength(5);

    // Scenario 11: Suite B at the exact same time succeeds in parallel!
    const suiteBHold = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: start,
      guestEndUtc: end,
      guestCount: 2,
      idempotencyKey: `s11-${runId}`,
      now,
      client: prisma,
    });
    expect(suiteBHold.holdId).toBeTruthy();
  });

  it("Scenarios 2a, 2b, 6, 12 & Echo-Loop: External calendar preempts unpaid hold, detects conflict on confirmed booking, applies cleaning buffers, handles move/delete, suppresses echo, and flags partner external edits", async () => {
    const now = new Date("2026-12-15T08:00:00.000Z");
    const conn = await connectOAuthCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteA,
      provider: "GOOGLE",
      externalCalendarId: "primary",
      externalCalendarName: "Suite A Google",
      tokens: { accessToken: "tok_1", refreshToken: "ref_1" },
      applyBuffersToExternal: true,
      now,
      client: prisma,
    });
    await prisma.calendarConnection.update({
      where: { id: conn.id },
      data: { lastSyncedAt: now, healthStatus: "HEALTHY" },
    });

    const adapter = new MockReadWriteAdapter("GOOGLE");

    // Scenario 2a: Customer creates unpaid hold [11:00, 13:00), then owner blocks [11:30, 13:30) externally
    const hold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2026-12-16T11:00:00.000Z"),
      guestEndUtc: new Date("2026-12-16T13:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s2a-${runId}`,
      now,
      client: prisma,
    });

    const extBlock: NormalizedExternalEvent = {
      externalEventId: "gcal_block_1",
      title: "Walk-in eigenaar",
      startUtc: new Date("2026-12-16T11:30:00.000Z"),
      endUtc: new Date("2026-12-16T13:30:00.000Z"),
      isBusy: true,
      isDeleted: false,
    };

    adapter.nextFullReconcile = async () => ({
      events: [extBlock],
      nextCursor: "gcal_cur_2",
      isFullSnapshot: true,
    });

    const sync2a = await syncInboundConnection({
      connectionId: conn.id,
      adapter,
      now,
      client: prisma,
    });
    expect(sync2a.holdsPreempted).toBe(1);
    expect(sync2a.eventsImported).toBe(1);
    expect(sync2a.conflictsDetected).toBe(0);

    const updatedHold = await prisma.bookingHold.findUniqueOrThrow({ where: { id: hold.holdId } });
    expect(updatedHold.status).toBe("EXPIRED");
    expect(updatedHold.releaseReason).toBe("PREEMPTED_BY_EXTERNAL_CALENDAR");

    // Scenario 12 (with applyBuffersToExternal=true): External block [11:30, 13:30) + 30m cleaning -> occupied [11:30, 14:00)
    // Booking at 13:30 must be rejected (overlaps cleaning buffer), booking at 14:00 succeeds!
    await expect(
      createBookingHold({
        suiteId: ids.suiteA,
        guestStartUtc: new Date("2026-12-16T13:30:00.000Z"),
        guestEndUtc: new Date("2026-12-16T15:30:00.000Z"),
        guestCount: 2,
        idempotencyKey: `s12-ext-buf-fail-${runId}`,
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SLOT_UNAVAILABLE" });

    const adjacentHold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2026-12-16T14:00:00.000Z"),
      guestEndUtc: new Date("2026-12-16T16:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s12-ext-buf-ok-${runId}`,
      userId: ids.customerUser,
      now,
      client: prisma,
    });
    const { booking: pendingBooking } = await createBookingFromHold({
      holdId: adjacentHold.holdId,
      customerUserId: ids.customerUser,
      customerName: "Anouk Bakker",
      customerEmail: "anouk@example.nl",
      idempotencyKey: `bk-s2b-${runId}`,
      now,
      client: prisma,
    });
    const confirmed = await confirmBooking({
      bookingId: pendingBooking.id,
      now,
      client: prisma,
    });
    expect(confirmed.outcome).toBe("CONFIRMED");

    // Push outbound event for confirmed booking (transactional outbox)
    const sweep1 = await sweepPendingCalendarOutbox({
      adapterFactory: () => adapter,
      now,
      client: prisma,
    });
    expect(sweep1.completedCount).toBeGreaterThanOrEqual(1);
    expect(adapter.createdBookings.some((b) => b.bookingId === pendingBooking.id)).toBe(true);

    // Echo-loop suppression: Google echoes back our own event with matching times -> suppressed, 0 conflicts
    adapter.nextPull = async () => ({
      events: [
        {
          externalEventId: `ext_${pendingBooking.id}`,
          title: "EigenSauna echo",
          startUtc: new Date("2026-12-16T14:00:00.000Z"),
          endUtc: new Date("2026-12-16T16:00:00.000Z"),
          isBusy: true,
          isDeleted: false,
          linkedBookingId: pendingBooking.id,
        },
      ],
      nextCursor: "gcal_cur_3",
      isFullSnapshot: false,
    });
    const echoSync = await syncInboundConnection({
      connectionId: conn.id,
      adapter,
      now,
      client: prisma,
    });
    expect(echoSync.echoesSuppressed).toBe(1);
    expect(echoSync.conflictsDetected).toBe(0);

    // Partner externally moves our confirmed booking in Google Calendar -> flags PARTNER_EDITED_EXTERNALLY without cancelling!
    adapter.nextPull = async () => ({
      events: [
        {
          externalEventId: `ext_${pendingBooking.id}`,
          title: "EigenSauna moved by partner",
          startUtc: new Date("2026-12-16T15:00:00.000Z"),
          endUtc: new Date("2026-12-16T17:00:00.000Z"),
          isBusy: true,
          isDeleted: false,
          linkedBookingId: pendingBooking.id,
        },
      ],
      nextCursor: "gcal_cur_4",
      isFullSnapshot: false,
    });
    const editSync = await syncInboundConnection({
      connectionId: conn.id,
      adapter,
      now,
      client: prisma,
    });
    expect(editSync.conflictsDetected).toBe(1);
    const stillConfirmed = await prisma.booking.findUniqueOrThrow({
      where: { id: pendingBooking.id },
    });
    expect(stillConfirmed.status).toBe("CONFIRMED");

    // Scenario 2b: External calendar adds a DIFFERENT busy event overlapping our CONFIRMED booking [14:00, 16:00)
    // Must store external event with hasConflict=true AND open HIGH BookingConflict while keeping booking CONFIRMED!
    adapter.nextPull = async () => ({
      events: [
        {
          externalEventId: "gcal_conflict_99",
          title: "Dubbele afspraak buiten platform",
          startUtc: new Date("2026-12-16T14:30:00.000Z"),
          endUtc: new Date("2026-12-16T15:30:00.000Z"),
          isBusy: true,
          isDeleted: false,
        },
      ],
      nextCursor: "gcal_cur_5",
      isFullSnapshot: false,
    });
    const conflictSync = await syncInboundConnection({
      connectionId: conn.id,
      adapter,
      now,
      client: prisma,
    });
    expect(conflictSync.conflictsDetected).toBe(1);
    expect(conflictSync.status).toBe("PARTIAL");

    const openOverlap = await prisma.bookingConflict.findFirst({
      where: {
        suiteId: ids.suiteA,
        bookingId: pendingBooking.id,
        conflictType: "EXTERNAL_OVERLAP_WITH_CONFIRMED_BOOKING",
        status: "OPEN",
      },
    });
    expect(openOverlap).not.toBeNull();

    // Admin resolves conflict
    const resolved = await resolveBookingConflict({
      conflictId: openOverlap!.id,
      status: "RESOLVED",
      resolvedByUserId: ids.adminUser,
      resolutionNotes: "Partner heeft externe afspraak verplaatst.",
      now,
      client: prisma,
    });
    expect(resolved.status).toBe("RESOLVED");

    // Scenario 6: External event gcal_block_1 is deleted -> slot [11:30, 13:30) reopens immediately!
    // Also test 410 Gone automatic fallback to fullReconcile
    adapter.nextPull = async () => {
      throw new CalendarProviderError({
        code: "SYNC_TOKEN_EXPIRED",
        httpStatus: 410,
        message: "410 Gone",
      });
    };
    adapter.nextFullReconcile = async () => ({
      events: [], // gcal_block_1 & gcal_conflict_99 removed from feed
      nextCursor: "gcal_cur_fresh",
      isFullSnapshot: true,
    });

    const syncAfterDelete = await syncInboundConnection({
      connectionId: conn.id,
      adapter,
      now,
      client: prisma,
    });
    expect(syncAfterDelete.status).toBe("SUCCESS");
    expect(syncAfterDelete.eventsDeleted).toBeGreaterThanOrEqual(1);

    // Slot [11:00, 13:00) is bookable again now that gcal_block_1 was deleted!
    const reopenedHold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2026-12-16T11:00:00.000Z"),
      guestEndUtc: new Date("2026-12-16T13:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s6-reopened-${runId}`,
      now,
      client: prisma,
    });
    expect(reopenedHold.holdId).toBeTruthy();

    // Cleanup connection so later scenarios start clean
    await prisma.calendarConnection.delete({ where: { id: conn.id } });
  });

  it("Scenarios 3, 4, 5, 8, 9 & 10: Outbound CREATE/UPDATE/DELETE, duplicate webhook idempotency, payment failure, late payment conflict, atomic reschedule, and manual booking", async () => {
    const now = new Date("2026-12-18T08:00:00.000Z");
    const conn = await connectOAuthCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteB,
      provider: "MICROSOFT",
      externalCalendarId: "ms_cal_1",
      externalCalendarName: "Suite B Outlook",
      tokens: { accessToken: "ms_tok", refreshToken: "ms_ref" },
      now,
      client: prisma,
    });
    // Mark connection healthy with fresh sync timestamp
    await prisma.calendarConnection.update({
      where: { id: conn.id },
      data: { lastSyncedAt: now, healthStatus: "HEALTHY" },
    });

    const msAdapter = new MockReadWriteAdapter("MICROSOFT");

    // Scenario 4: Payment failure -> booking EXPIRED, slot reopens, zero outbound event created
    const holdFail = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: new Date("2026-12-20T09:00:00.000Z"),
      guestEndUtc: new Date("2026-12-20T11:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s4-hold-${runId}`,
      now,
      client: prisma,
    });
    const { booking: bkFail } = await createBookingFromHold({
      holdId: holdFail.holdId,
      customerName: "Mees Jansen",
      customerEmail: "mees@example.nl",
      idempotencyKey: `s4-bk-${runId}`,
      now,
      client: prisma,
    });
    await expirePendingBooking({ bookingId: bkFail.id, reason: "MOLLIE_FAILED", now, client: prisma });
    const failJobs = await prisma.calendarOutboxJob.count({ where: { bookingId: bkFail.id } });
    expect(failJobs).toBe(0);

    // Scenario 5: Duplicate concurrent payment confirmations -> exactly 1 outbound event created!
    const holdDup = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: new Date("2026-12-20T09:00:00.000Z"), // Same slot reopened by Scenario 4!
      guestEndUtc: new Date("2026-12-20T11:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s5-hold-${runId}`,
      now,
      client: prisma,
    });
    const { booking: bkDup } = await createBookingFromHold({
      holdId: holdDup.holdId,
      customerName: "Bram Visser",
      customerEmail: "bram@example.nl",
      idempotencyKey: `s5-bk-${runId}`,
      now,
      client: prisma,
    });
    const [c1, c2] = await Promise.all([
      confirmBooking({ bookingId: bkDup.id, now, client: prisma }),
      confirmBooking({ bookingId: bkDup.id, now, client: prisma }),
    ]);
    expect([c1.outcome, c2.outcome].sort()).toEqual(["ALREADY_CONFIRMED", "CONFIRMED"]);

    await sweepPendingCalendarOutbox({ adapterFactory: () => msAdapter, now, client: prisma });
    expect(msAdapter.createdBookings.filter((b) => b.bookingId === bkDup.id)).toHaveLength(1);

    // Scenario 9: Atomic reschedule -> updates outbound event; colliding reschedule rolls back
    const rescheduled = await rescheduleBooking({
      bookingId: bkDup.id,
      newGuestStartUtc: new Date("2026-12-20T12:00:00.000Z"),
      newGuestEndUtc: new Date("2026-12-20T14:00:00.000Z"),
      actorRole: "CUSTOMER",
      now,
      client: prisma,
    });
    expect(rescheduled.booking.guestStartUtc).toBe("2026-12-20T12:00:00.000Z");
    await sweepPendingCalendarOutbox({ adapterFactory: () => msAdapter, now, client: prisma });
    expect(msAdapter.updatedBookings.some((u) => u.booking.bookingId === bkDup.id)).toBe(true);

    // Scenario 10: Partner manual booking blocks online customers & pushes outbound CREATE
    const manual = await createManualBooking({
      suiteId: ids.suiteB,
      partnerOrgId: ids.org,
      actorUserId: ids.partnerUser,
      customerName: "Walk-in Gast",
      customerEmail: "walkin@example.nl",
      guestStartUtc: new Date("2026-12-20T15:00:00.000Z"),
      guestEndUtc: new Date("2026-12-20T17:00:00.000Z"),
      guestCount: 2,
      now,
      client: prisma,
    });
    await sweepPendingCalendarOutbox({ adapterFactory: () => msAdapter, now, client: prisma });
    expect(msAdapter.createdBookings.some((b) => b.bookingId === manual.id)).toBe(true);

    // Reschedule colliding with manual booking rolls back cleanly!
    await expect(
      rescheduleBooking({
        bookingId: bkDup.id,
        newGuestStartUtc: new Date("2026-12-20T15:00:00.000Z"),
        newGuestEndUtc: new Date("2026-12-20T17:00:00.000Z"),
        actorRole: "CUSTOMER",
        now,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SLOT_UNAVAILABLE" });

    // Scenario 3: Customer cancels booking -> slot reopens & outbound DELETE sent!
    const cancelled = await cancelBooking({
      bookingId: bkDup.id,
      cancelledBy: "CUSTOMER",
      now,
      client: prisma,
    });
    expect(cancelled.booking.status).toBe("CANCELLED_BY_CUSTOMER");
    await sweepPendingCalendarOutbox({ adapterFactory: () => msAdapter, now, client: prisma });
    expect(msAdapter.deletedEventIds).toContain(`ext_${bkDup.id}`);

    // Scenario 8: Expired hold + late payment conflict creates CRITICAL BookingConflict
    const holdLate = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: new Date("2026-12-21T10:00:00.000Z"),
      guestEndUtc: new Date("2026-12-21T12:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s8-late-${runId}`,
      now,
      client: prisma,
    });
    const { booking: bkLate } = await createBookingFromHold({
      holdId: holdLate.holdId,
      customerName: "Late Payer",
      customerEmail: "late@example.nl",
      idempotencyKey: `s8-bk-late-${runId}`,
      now,
      client: prisma,
    });
    const afterExpiry = new Date(now.getTime() + 20 * 60_000);
    // Keep connection fresh for afterExpiry
    await prisma.calendarConnection.update({
      where: { id: conn.id },
      data: { lastSyncedAt: afterExpiry },
    });
    // Another customer claims the slot after hold expiry
    const holdClaim = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: new Date("2026-12-21T10:00:00.000Z"),
      guestEndUtc: new Date("2026-12-21T12:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `s8-claim-${runId}`,
      now: afterExpiry,
      client: prisma,
    });
    expect(holdClaim.holdId).toBeTruthy();

    const lateConfirm = await confirmBooking({
      bookingId: bkLate.id,
      now: afterExpiry,
      client: prisma,
    });
    expect(lateConfirm.outcome).toBe("CONFLICT_REQUIRES_REFUND");

    const lateConflict = await prisma.bookingConflict.findFirst({
      where: {
        bookingId: bkLate.id,
        conflictType: "LATE_PAYMENT_SLOT_CONFLICT",
        severity: "CRITICAL",
      },
    });
    expect(lateConflict).not.toBeNull();

    // Outbox Dead-Letter Queue & Admin Replay + Webhook Renewal verification
    // Mutate booking guestCount so payloadHash differs from lastSyncedHash and UPDATE calls provider
    await prisma.booking.update({
      where: { id: manual.id },
      data: { guestCount: 3 },
    });
    msAdapter.failOutboundError = new CalendarProviderError({
      code: "UPSTREAM_UNAVAILABLE",
      httpStatus: 503,
      message: "Simulated outage",
    });
    const dlqJob = await prisma.calendarOutboxJob.create({
      data: {
        suiteId: ids.suiteB,
        bookingId: manual.id,
        operation: "UPDATE",
        status: "PENDING",
        attempts: 7, // Next failure hits maxAttempts=8 -> DEAD_LETTER
        maxAttempts: 8,
        nextRetryAt: afterExpiry,
      },
    });
    const dlqRes = await processCalendarOutboxJob({
      jobId: dlqJob.id,
      adapterFactory: () => msAdapter,
      now: afterExpiry,
      client: prisma,
    });
    expect(dlqRes.status).toBe("DEAD_LETTER");

    // Admin replays after provider recovers
    msAdapter.failOutboundError = null;
    await replayDeadLetterOutboxJob({ jobId: dlqJob.id, now: afterExpiry, client: prisma });
    const replayed = await processCalendarOutboxJob({
      jobId: dlqJob.id,
      adapterFactory: () => msAdapter,
      now: afterExpiry,
      client: prisma,
    });
    expect(replayed.status).toBe("COMPLETED");

    // Webhook renewal for Microsoft subscription expiring within 36h
    await prisma.calendarConnection.update({
      where: { id: conn.id },
      data: { webhookExpiresAt: new Date(afterExpiry.getTime() + 10 * 60 * 60_000) },
    });
    const renewed = await renewExpiringWebhooks({
      adapterFactory: () => msAdapter,
      now: afterExpiry,
      client: prisma,
    });
    expect(renewed.renewedCount).toBeGreaterThanOrEqual(1);

    await prisma.calendarConnection.delete({ where: { id: conn.id } });
  });

  it("Scenario 7: External calendar API failures & OAuth revocation fail-close affected suite (503) while sibling suite stays bookable", async () => {
    const now = new Date("2026-12-22T08:00:00.000Z");

    const connA = await connectIcalCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteA,
      icalUrl: "https://partner-feed.example.com/suite-a.ics",
      dnsLookup: async () => ["93.184.216.34"],
      now,
      client: prisma,
    });
    await prisma.calendarConnection.update({
      where: { id: connA.id },
      data: { lastSyncedAt: now, healthStatus: "HEALTHY" },
    });

    // Simulate 1st transient failure -> DEGRADED (still within staleness threshold)
    const failingAdapter: CalendarProviderAdapter = {
      provider: "ICAL",
      accessMode: "READ_ONLY",
      pullChanges: async () => {
        throw new CalendarProviderError({
          code: "UPSTREAM_UNAVAILABLE",
          httpStatus: 503,
          message: "503 Service Unavailable",
        });
      },
      fullReconcile: async () => {
        throw new CalendarProviderError({
          code: "UPSTREAM_UNAVAILABLE",
          httpStatus: 503,
          message: "503 Service Unavailable",
        });
      },
    };

    const fail1 = await syncInboundConnection({
      connectionId: connA.id,
      adapter: failingAdapter,
      now: new Date(now.getTime() + 5 * 60_000),
      client: prisma,
    });
    expect(fail1.healthStatus).toBe("DEGRADED");

    // 2nd failure -> still DEGRADED
    const fail2 = await syncInboundConnection({
      connectionId: connA.id,
      adapter: failingAdapter,
      now: new Date(now.getTime() + 10 * 60_000),
      client: prisma,
    });
    expect(fail2.healthStatus).toBe("DEGRADED");

    // 3rd consecutive failure -> STALE (fail-closed!)
    const fail3 = await syncInboundConnection({
      connectionId: connA.id,
      adapter: failingAdapter,
      now: new Date(now.getTime() + 15 * 60_000),
      client: prisma,
    });
    expect(fail3.healthStatus).toBe("STALE");

    // Affected suite A is fail-closed: availability returns bookable=false and POST hold returns 503 CALENDAR_UNAVAILABLE
    const availA = await getSuiteAvailability({
      suiteId: ids.suiteA,
      localDate: "2026-12-23",
      durationMins: 120,
      now: new Date(now.getTime() + 15 * 60_000),
      client: prisma,
    });
    expect(availA.bookable).toBe(false);
    expect(availA.unavailableReason).toBe("CALENDAR_SYNC_UNHEALTHY");

    await expect(
      createBookingHold({
        suiteId: ids.suiteA,
        guestStartUtc: new Date("2026-12-23T10:00:00.000Z"),
        guestEndUtc: new Date("2026-12-23T12:00:00.000Z"),
        guestCount: 2,
        idempotencyKey: `s7-blocked-${runId}`,
        now: new Date(now.getTime() + 15 * 60_000),
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: "CALENDAR_UNAVAILABLE" });

    // Sibling suite B (healthy) remains fully bookable!
    const availB = await getSuiteAvailability({
      suiteId: ids.suiteB,
      localDate: "2026-12-23",
      durationMins: 120,
      now: new Date(now.getTime() + 15 * 60_000),
      client: prisma,
    });
    expect(availB.bookable).toBe(true);
    expect(availB.slots.length).toBeGreaterThan(0);

    // Also test OAuth 401 -> immediate DISCONNECTED + evaluateStaleConnections helper
    const connGoogle = await connectOAuthCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteB,
      provider: "GOOGLE",
      externalCalendarId: "primary",
      tokens: { accessToken: "revoked_tok" },
      now,
      client: prisma,
    });
    await prisma.calendarConnection.update({
      where: { id: connGoogle.id },
      data: { lastSyncedAt: now },
    });

    const staleSweep = await evaluateStaleConnections({
      now: new Date(now.getTime() + 45 * 60_000),
      client: prisma,
    });
    expect(staleSweep.connectionIds).toContain(connGoogle.id);

    const revokedAdapter: CalendarProviderAdapter = {
      provider: "GOOGLE",
      accessMode: "READ_WRITE",
      pullChanges: async () => {
        throw new CalendarProviderError({
          code: "AUTH_REVOKED",
          httpStatus: 401,
          message: "OAuth token revoked",
        });
      },
      fullReconcile: async () => {
        throw new CalendarProviderError({
          code: "AUTH_REVOKED",
          httpStatus: 401,
          message: "OAuth token revoked",
        });
      },
    };
    const revokedRes = await syncInboundConnection({
      connectionId: connGoogle.id,
      adapter: revokedAdapter,
      now: new Date(now.getTime() + 46 * 60_000),
      client: prisma,
    });
    expect(revokedRes.healthStatus).toBe("DISCONNECTED");

    await prisma.calendarConnection.deleteMany({
      where: { id: { in: [connA.id, connGoogle.id] } },
    });
  });
});
