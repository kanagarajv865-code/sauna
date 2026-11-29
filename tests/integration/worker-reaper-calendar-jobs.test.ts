import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelBooking,
  closeBookingEngineRedis,
  confirmBooking,
  createBookingFromHold,
  createBookingHold,
  reapExpiredHolds,
  recomputeSuiteDailyAvailability,
} from "@privesauna/booking-engine";
import {
  CalendarProviderError,
  connectIcalCalendar,
  connectOAuthCalendar,
  decryptCalendarConnection,
  processCalendarOutboxJob,
  renewExpiringWebhooks,
  sweepPendingCalendarOutbox,
  syncInboundConnection,
  type CalendarProviderAdapter,
  type DecryptedCalendarConnection,
  type InboundSyncResult,
  type OutboundBookingPayload,
} from "@privesauna/calendar-sync";
import { createPrismaClient } from "@privesauna/db";
import { parseEnv } from "@privesauna/shared";
import { parseRedisConnectionOptions } from "../../apps/worker/src/queues";
import {
  createWorkerRuntime,
  drainExpiredHolds,
  QueueEvents,
} from "../../apps/worker/src/runtime";

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://privesauna:privesauna_dev@localhost:5432/privesauna?schema=public";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

const prisma = createPrismaClient(databaseUrl);
const runId = crypto.randomBytes(4).toString("hex");
const queuePrefix = `bull_test_${runId}`;

const ids = {
  partnerUser: `wrk_pu_${runId}`,
  customerUser: `wrk_cu_${runId}`,
  org: `wrk_org_${runId}`,
  location: `wrk_loc_${runId}`,
  suiteA: `wrk_suite_a_${runId}`,
  suiteB: `wrk_suite_b_${runId}`,
};

async function seedSuite(suiteId: string, slug: string) {
  await prisma.suite.create({
    data: {
      id: suiteId,
      locationId: ids.location,
      slug,
      name: `Worker Suite ${slug}`,
      minGuests: 1,
      maxGuests: 4,
      includedGuests: 2,
      basePriceCents: 12000,
      extraGuestPriceCents: 2000,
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
      priceCents: 12000,
      includedGuests: 2,
      extraGuestPriceCents: 2000,
      isActive: true,
    },
  });

  for (let dow = 1; dow <= 7; dow += 1) {
    await prisma.suiteWeeklySchedule.create({
      data: {
        suiteId,
        dayOfWeek: dow,
        openLocalTime: "08:00",
        closeLocalTime: "23:59",
        isClosed: false,
      },
    });
  }
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: [
      {
        id: ids.partnerUser,
        email: `wrk-partner-${runId}@eigensauna.nl`,
        name: "Worker Partner",
        platformRole: "CUSTOMER",
        emailVerified: true,
      },
      {
        id: ids.customerUser,
        email: `wrk-customer-${runId}@eigensauna.nl`,
        name: "Sanne Bakker",
        platformRole: "CUSTOMER",
        emailVerified: true,
      },
    ],
  });

  await prisma.partnerOrganization.create({
    data: {
      id: ids.org,
      slug: `wrk-org-${runId}`,
      legalName: `Worker Sauna ${runId} B.V.`,
      tradeName: `Worker Sauna ${runId}`,
      status: "ACTIVE",
    },
  });

  await prisma.partnerMember.create({
    data: {
      userId: ids.partnerUser,
      partnerOrgId: ids.org,
      role: "OWNER",
    },
  });

  await prisma.location.create({
    data: {
      id: ids.location,
      partnerOrgId: ids.org,
      slug: `wrk-loc-${runId}`,
      name: `Worker Wellness ${runId}`,
      status: "ACTIVE",
      addressLine1: "Kanaalweg 5",
      postcode: "3526KL",
      city: "Utrecht",
      province: "Utrecht",
      countryCode: "NL",
      timezone: "Europe/Amsterdam",
      cancellationPolicyType: "MODERATE",
    },
  });

  await seedSuite(ids.suiteA, `wrk-a-${runId}`);
  await seedSuite(ids.suiteB, `wrk-b-${runId}`);
});

afterAll(async () => {
  const suiteIds = [ids.suiteA, ids.suiteB];
  await prisma.bookingConflict.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.calendarOutboxJob.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.outboundCalendarEvent.deleteMany({
    where: { connection: { suiteId: { in: suiteIds } } },
  });
  await prisma.calendarSyncLog.deleteMany({
    where: { connection: { suiteId: { in: suiteIds } } },
  });
  await prisma.resourceAllocation.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.externalCalendarEvent.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.calendarConnection.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.bookingStatusHistory.deleteMany({
    where: { booking: { suiteId: { in: suiteIds } } },
  });
  await prisma.booking.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.bookingHold.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.suiteDailyAvailability.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.suiteWeeklySchedule.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.suiteDurationOption.deleteMany({ where: { suiteId: { in: suiteIds } } });
  await prisma.suite.deleteMany({ where: { id: { in: suiteIds } } });
  await prisma.location.deleteMany({ where: { id: ids.location } });
  await prisma.partnerMember.deleteMany({ where: { partnerOrgId: ids.org } });
  await prisma.partnerOrganization.deleteMany({ where: { id: ids.org } });
  await prisma.user.deleteMany({ where: { id: { in: [ids.partnerUser, ids.customerUser] } } });

  await closeBookingEngineRedis();
  await prisma.$disconnect();
});

describe("Hold Reaper hardening & concurrency safety", () => {
  it("never expires a CONFIRMED BOOKING allocation that shares hold_id, records status history, and reaps orphan HOLD allocations", async () => {
    const t0 = new Date("2027-01-10T08:00:00.000Z");

    // 1. Confirmed booking converted from hold (allocation still retains hold_id!)
    const holdConfirmed = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-15T10:00:00.000Z"),
      guestEndUtc: new Date("2027-01-15T12:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `wrk-reap-confirmed-${runId}`,
      now: t0,
      client: prisma,
    });
    const bookingConfirmed = await createBookingFromHold({
      holdId: holdConfirmed.holdId,
      customerName: "Sanne Bakker",
      customerEmail: "sanne@example.nl",
      idempotencyKey: `wrk-reap-bk-confirmed-${runId}`,
      now: t0,
      client: prisma,
    });
    await confirmBooking({
      bookingId: bookingConfirmed.booking.id,
      now: t0,
      client: prisma,
    });

    // Simulate worst-case stale hold state where hold row somehow reverted or raced while BOOKING alloc is ACTIVE
    // Even if reapExpiredHolds sees a hold_id, it MUST filter kind = 'HOLD' AND status = 'ACTIVE' AND expires_at_utc <= now!
    const confirmedAllocBefore = await prisma.resourceAllocation.findUnique({
      where: { bookingId: bookingConfirmed.booking.id },
    });
    expect(confirmedAllocBefore?.kind).toBe("BOOKING");
    expect(confirmedAllocBefore?.status).toBe("ACTIVE");
    expect(confirmedAllocBefore?.holdId).toBe(holdConfirmed.holdId);

    // 2. Expiring hold with PENDING_PAYMENT booking -> must record BookingStatusHistory
    const holdExpiring = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-01-15T14:00:00.000Z"),
      guestEndUtc: new Date("2027-01-15T16:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `wrk-reap-expiring-${runId}`,
      now: t0,
      client: prisma,
    });
    const bookingExpiring = await createBookingFromHold({
      holdId: holdExpiring.holdId,
      customerName: "Sanne Bakker",
      customerEmail: "sanne@example.nl",
      idempotencyKey: `wrk-reap-bk-expiring-${runId}`,
      now: t0,
      client: prisma,
    });

    // 3. Orphan expired HOLD allocation (bookingHold already marked EXPIRED, but allocation left ACTIVE)
    const holdOrphan = await createBookingHold({
      suiteId: ids.suiteB,
      guestStartUtc: new Date("2027-01-16T10:00:00.000Z"),
      guestEndUtc: new Date("2027-01-16T12:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `wrk-reap-orphan-${runId}`,
      now: t0,
      client: prisma,
    });
    await prisma.bookingHold.update({
      where: { id: holdOrphan.holdId },
      data: { status: "EXPIRED", releaseReason: "MANUAL_DESYNC" },
    });

    // Run reaper after TTL expiry
    const tAfterExpiry = new Date("2027-01-10T09:00:00.000Z");
    const reaped = await reapExpiredHolds({ now: tAfterExpiry, client: prisma });

    expect(reaped.expiredHoldCount).toBe(2);
    expect(reaped.expiredBookingCount).toBe(1);

    // Confirmed booking's allocation MUST still be ACTIVE!
    const confirmedAllocAfter = await prisma.resourceAllocation.findUnique({
      where: { bookingId: bookingConfirmed.booking.id },
    });
    expect(confirmedAllocAfter?.status).toBe("ACTIVE");
    expect(confirmedAllocAfter?.kind).toBe("BOOKING");

    // Expiring booking MUST be EXPIRED with a BookingStatusHistory entry!
    const history = await prisma.bookingStatusHistory.findMany({
      where: { bookingId: bookingExpiring.booking.id, toStatus: "EXPIRED" },
    });
    expect(history).toHaveLength(1);
    expect(history[0]?.fromStatus).toBe("PENDING_PAYMENT");
    expect(history[0]?.reason).toBe("HOLD_TTL_EXPIRED");

    // Orphan HOLD allocation MUST now be EXPIRED!
    const orphanAllocAfter = await prisma.resourceAllocation.findUnique({
      where: { holdId: holdOrphan.holdId },
    });
    expect(orphanAllocAfter?.status).toBe("EXPIRED");
  });

  it("drainExpiredHolds clears multi-batch spikes across batchLimit boundaries", async () => {
    const t0 = new Date("2027-01-11T08:00:00.000Z");
    const starts = [
      "2027-01-20T09:00:00.000Z",
      "2027-01-20T12:00:00.000Z",
      "2027-01-20T15:00:00.000Z",
      "2027-01-21T09:00:00.000Z",
      "2027-01-21T12:00:00.000Z",
    ];
    for (let i = 0; i < starts.length; i += 1) {
      const start = new Date(starts[i]!);
      await createBookingHold({
        suiteId: ids.suiteB,
        guestStartUtc: start,
        guestEndUtc: new Date(start.getTime() + 120 * 60_000),
        guestCount: 2,
        idempotencyKey: `wrk-drain-${i}-${runId}`,
        now: t0,
        client: prisma,
      });
    }

    const tExpired = new Date("2027-01-11T09:00:00.000Z");
    const drained = await drainExpiredHolds({
      client: prisma,
      now: tExpired,
      batchLimit: 2,
      maxBatches: 10,
    });

    expect(drained.expiredHoldCount).toBe(5);
    expect(drained.batches).toBe(3);
  });
});

describe("Calendar sync jobs: iCal 304, OAuth token refresh, atomic outbox claim, stuck recovery & ghost prevention", () => {
  it("uses iCal conditional GET (pullChanges -> 304) after storing ETag and refreshes future daily availability on STALE recovery", async () => {
    const t0 = new Date("2027-02-01T08:00:00.000Z");
    const futureDate = "2027-02-10";

    // Pre-populate future suite_daily_availability cache
    await recomputeSuiteDailyAvailability({
      suiteId: ids.suiteB,
      localDates: [futureDate],
      now: t0,
      client: prisma,
    });

    const conn = await connectIcalCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteB,
      icalUrl: "https://calendar.example.com/feed.ics",
      dnsLookup: async () => ["93.184.216.34"],
      now: t0,
      client: prisma,
    });

    let fullCalls = 0;
    let pullCalls = 0;
    let shouldFail = false;

    const icalMockAdapter: CalendarProviderAdapter = {
      provider: "ICAL",
      accessMode: "READ_ONLY",
      async fullReconcile(): Promise<InboundSyncResult> {
        fullCalls += 1;
        if (shouldFail) {
          throw new CalendarProviderError({ code: "UPSTREAM_UNAVAILABLE", message: "503" });
        }
        return {
          events: [],
          isFullSnapshot: true,
          icalEtag: '"etag-v1"',
          icalLastModified: "Mon, 01 Feb 2027 08:00:00 GMT",
        };
      },
      async pullChanges(c: DecryptedCalendarConnection): Promise<InboundSyncResult> {
        pullCalls += 1;
        expect(c.icalEtag).toBe('"etag-v1"');
        if (shouldFail) {
          throw new CalendarProviderError({ code: "UPSTREAM_UNAVAILABLE", message: "503" });
        }
        return {
          events: [],
          isFullSnapshot: false,
          notModified: true,
          icalEtag: '"etag-v1"',
        };
      },
    };

    // Initial sync: no ETag yet -> calls fullReconcile
    const first = await syncInboundConnection({
      connectionId: conn.id,
      adapter: icalMockAdapter,
      now: t0,
      client: prisma,
    });
    expect(first.status).toBe("SUCCESS");
    expect(fullCalls).toBe(1);
    expect(pullCalls).toBe(0);

    // Second sync: has icalEtag -> MUST call pullChanges (304 Not Modified) instead of fullReconcile!
    const second = await syncInboundConnection({
      connectionId: conn.id,
      adapter: icalMockAdapter,
      now: new Date("2027-02-01T08:05:00.000Z"),
      client: prisma,
    });
    expect(second.notModified).toBe(true);
    expect(fullCalls).toBe(1);
    expect(pullCalls).toBe(1);

    // Trigger 3 failures -> STALE -> future cached suite_daily_availability MUST fail-close!
    shouldFail = true;
    for (let i = 1; i <= 3; i += 1) {
      await syncInboundConnection({
        connectionId: conn.id,
        adapter: icalMockAdapter,
        now: new Date(t0.getTime() + (5 + i) * 60_000),
        client: prisma,
      });
    }
    const staleDaily = await prisma.suiteDailyAvailability.findUnique({
      where: {
        suiteId_localDate: {
          suiteId: ids.suiteB,
          localDate: new Date(`${futureDate}T00:00:00.000Z`),
        },
      },
    });
    expect(staleDaily?.isBookable).toBe(false);

    // Now recover via 304 Not Modified -> future cached suite_daily_availability MUST become bookable again!
    shouldFail = false;
    const recovered = await syncInboundConnection({
      connectionId: conn.id,
      adapter: icalMockAdapter,
      now: new Date("2027-02-01T08:15:00.000Z"),
      client: prisma,
    });
    expect(recovered.healthStatus).toBe("HEALTHY");
    expect(recovered.notModified).toBe(true);

    const recoveredDaily = await prisma.suiteDailyAvailability.findUnique({
      where: {
        suiteId_localDate: {
          suiteId: ids.suiteB,
          localDate: new Date(`${futureDate}T00:00:00.000Z`),
        },
      },
    });
    expect(recoveredDaily?.isBookable).toBe(true);

    await prisma.calendarConnection.delete({ where: { id: conn.id } });
  });

  it("refreshes expired OAuth access tokens during outbound outbox processing and prevents duplicate concurrent claims & stuck PROCESSING", async () => {
    const t0 = new Date("2027-02-05T08:00:00.000Z");

    await prisma.calendarOutboxJob.deleteMany({ where: { suiteId: ids.suiteA } });

    const conn = await connectOAuthCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteA,
      provider: "GOOGLE",
      externalCalendarId: `cal-outbox-${runId}`,
      externalCalendarName: "Partner GCal",
      tokens: {
        accessToken: "expired_access_token",
        refreshToken: "valid_refresh_token",
        expiresAt: new Date(t0.getTime() - 60_000), // already expired!
      },
      now: t0,
      client: prisma,
    });

    await prisma.calendarConnection.update({
      where: { id: conn.id },
      data: { lastSyncedAt: t0, healthStatus: "HEALTHY" },
    });

    const hold = await createBookingHold({
      suiteId: ids.suiteA,
      guestStartUtc: new Date("2027-02-12T10:00:00.000Z"),
      guestEndUtc: new Date("2027-02-12T12:00:00.000Z"),
      guestCount: 2,
      idempotencyKey: `wrk-outbox-hold-${runId}`,
      now: t0,
      client: prisma,
    });
    const bk = await createBookingFromHold({
      holdId: hold.holdId,
      customerName: "Sanne Bakker",
      customerEmail: "sanne@example.nl",
      idempotencyKey: `wrk-outbox-bk-${runId}`,
      now: t0,
      client: prisma,
    });
    await confirmBooking({ bookingId: bk.booking.id, now: t0, client: prisma });

    const outboxJob = await prisma.calendarOutboxJob.findFirstOrThrow({
      where: { bookingId: bk.booking.id, operation: "CREATE" },
    });

    let refreshCount = 0;
    let createCount = 0;
    let seenTokenOnCreate: string | null = null;

    const refreshAdapter: CalendarProviderAdapter = {
      provider: "GOOGLE",
      accessMode: "READ_WRITE",
      async pullChanges() {
        return { events: [], isFullSnapshot: false };
      },
      async fullReconcile() {
        return { events: [], isFullSnapshot: true };
      },
      async refreshAccessToken(rt: string) {
        refreshCount += 1;
        expect(rt).toBe("valid_refresh_token");
        return {
          accessToken: "fresh_access_token_123",
          refreshToken: "valid_refresh_token",
          expiresAt: new Date(t0.getTime() + 3600_000),
        };
      },
      async createEvent(c: DecryptedCalendarConnection, payload: OutboundBookingPayload) {
        // Introduce tiny delay so concurrent caller hits the atomic claim check while PROCESSING
        await new Promise((r) => setTimeout(r, 40));
        createCount += 1;
        seenTokenOnCreate = c.accessToken;
        return { externalEventId: `gcal_fresh_${payload.bookingId}`, etag: '"e-fresh"' };
      },
    };

    // Fire TWO concurrent processCalendarOutboxJob calls on the same PENDING job!
    const [resA, resB] = await Promise.all([
      processCalendarOutboxJob({
        jobId: outboxJob.id,
        adapterFactory: () => refreshAdapter,
        now: t0,
        client: prisma,
      }),
      processCalendarOutboxJob({
        jobId: outboxJob.id,
        adapterFactory: () => refreshAdapter,
        now: t0,
        client: prisma,
      }),
    ]);

    // Exactly ONE worker must have claimed & created the external event, with refreshed token!
    expect(createCount).toBe(1);
    expect(refreshCount).toBe(1);
    expect(seenTokenOnCreate).toBe("fresh_access_token_123");
    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual(["COMPLETED", "PROCESSING"]);

    // Verify refreshed access token was persisted encrypted in DB
    const refreshedConnRow = await prisma.calendarConnection.findUniqueOrThrow({
      where: { id: conn.id },
    });
    expect(decryptCalendarConnection(refreshedConnRow, "Europe/Amsterdam").accessToken).toBe(
      "fresh_access_token_123",
    );

    // Now test stale PROCESSING recovery + ghost event prevention on cancelled booking!
    await cancelBooking({
      bookingId: bk.booking.id,
      cancelledBy: "CUSTOMER",
      reason: "Test cancel",
      now: t0,
      client: prisma,
    });

    // Simulate a CREATE outbox job stranded in PROCESSING from 10 minutes ago for the now-CANCELLED booking
    const stuckCreateJob = await prisma.calendarOutboxJob.create({
      data: {
        suiteId: ids.suiteA,
        bookingId: bk.booking.id,
        operation: "CREATE",
        status: "PROCESSING",
        attempts: 1,
        maxAttempts: 8,
        updatedAt: new Date(t0.getTime() - 10 * 60_000),
      },
    });

    // Also simulate a PROCESSING job that already exhausted maxAttempts -> must move to DEAD_LETTER
    const exhaustedStuckJob = await prisma.calendarOutboxJob.create({
      data: {
        suiteId: ids.suiteA,
        bookingId: bk.booking.id,
        operation: "DELETE",
        status: "PROCESSING",
        attempts: 8,
        maxAttempts: 8,
        updatedAt: new Date(t0.getTime() - 10 * 60_000),
      },
    });

    createCount = 0;
    const sweep = await sweepPendingCalendarOutbox({
      adapterFactory: () => ({
        ...refreshAdapter,
        async deleteEvent() {},
      }),
      now: t0,
      client: prisma,
    });

    expect(sweep.reclaimedCount).toBeGreaterThanOrEqual(2);
    // Stale CREATE for cancelled booking MUST NOT call createEvent (no ghost event!)
    expect(createCount).toBe(0);

    const stuckCreateAfter = await prisma.calendarOutboxJob.findUniqueOrThrow({
      where: { id: stuckCreateJob.id },
    });
    expect(stuckCreateAfter.status).toBe("COMPLETED");

    const exhaustedAfter = await prisma.calendarOutboxJob.findUniqueOrThrow({
      where: { id: exhaustedStuckJob.id },
    });
    expect(exhaustedAfter.status).toBe("DEAD_LETTER");

    await prisma.calendarConnection.delete({ where: { id: conn.id } });
  });

  it("handles corrupted encrypted tokens (VAULT_DECRYPT_FAILED) cleanly in inbound sync and webhook renewal without crashing jobs", async () => {
    const t0 = new Date("2027-02-06T08:00:00.000Z");
    const futureDate = "2027-02-15";

    await recomputeSuiteDailyAvailability({
      suiteId: ids.suiteB,
      localDates: [futureDate],
      now: t0,
      client: prisma,
    });

    const brokenConn = await prisma.calendarConnection.create({
      data: {
        partnerOrgId: ids.org,
        suiteId: ids.suiteB,
        provider: "GOOGLE",
        accessMode: "READ_WRITE",
        externalCalendarId: "primary",
        accessTokenEnc: "v1:not-valid-ciphertext",
        healthStatus: "HEALTHY",
        lastSyncedAt: t0,
      },
    });

    // Inbound sync must catch VAULT_DECRYPT_FAILED, mark DISCONNECTED, and fail-close daily availability
    const summary = await syncInboundConnection({
      connectionId: brokenConn.id,
      now: t0,
      client: prisma,
    });
    expect(summary.status).toBe("FAILED");
    expect(summary.healthStatus).toBe("DISCONNECTED");
    expect(summary.errorCode).toBe("VAULT_DECRYPT_FAILED");

    const dailyAfter = await prisma.suiteDailyAvailability.findUnique({
      where: {
        suiteId_localDate: {
          suiteId: ids.suiteB,
          localDate: new Date(`${futureDate}T00:00:00.000Z`),
        },
      },
    });
    expect(dailyAfter?.isBookable).toBe(false);

    // Test renewExpiringWebhooks auth revocation -> marks DISCONNECTED
    const revokeConn = await connectOAuthCalendar({
      partnerOrgId: ids.org,
      suiteId: ids.suiteA,
      provider: "MICROSOFT",
      externalCalendarId: `ms-revoke-${runId}`,
      externalCalendarName: "MS Revoke",
      tokens: {
        accessToken: "tok_ms",
        refreshToken: "ref_ms",
        expiresAt: new Date(t0.getTime() + 3600_000),
      },
      now: t0,
      client: prisma,
    });
    await prisma.calendarConnection.update({
      where: { id: revokeConn.id },
      data: { lastSyncedAt: t0, healthStatus: "HEALTHY", webhookExpiresAt: t0 },
    });

    const renewRes = await renewExpiringWebhooks({
      now: t0,
      client: prisma,
      adapterFactory: () => ({
        provider: "MICROSOFT",
        accessMode: "READ_WRITE",
        async pullChanges() {
          return { events: [], isFullSnapshot: false };
        },
        async fullReconcile() {
          return { events: [], isFullSnapshot: true };
        },
        async renewWebhook() {
          throw new CalendarProviderError({ code: "AUTH_REVOKED", httpStatus: 401, message: "Revoked" });
        },
      }),
    });
    expect(renewRes.failedCount).toBeGreaterThanOrEqual(1);

    const revokeConnAfter = await prisma.calendarConnection.findUniqueOrThrow({
      where: { id: revokeConn.id },
    });
    expect(revokeConnAfter.healthStatus).toBe("DISCONNECTED");

    await prisma.calendarConnection.deleteMany({
      where: { id: { in: [brokenConn.id, revokeConn.id] } },
    });
  });
});

describe("Real BullMQ Worker Runtime integration (live Redis + PostgreSQL)", () => {
  it("executes hold reaper, calendar inbound/outbound jobs, handles missing IDs & UnrecoverableError, and shuts down idempotently", async () => {
    const env = parseEnv();
    const connection = parseRedisConnectionOptions(redisUrl);
    const logs: Array<{ level: string; event: string; data?: Record<string, unknown> }> = [];

    const runtime = await createWorkerRuntime({
      env,
      client: prisma,
      connection,
      queuePrefix,
      registerSchedulers: false,
      disconnectClientsOnClose: false,
      log: (level, event, data) => {
        logs.push({ level, event, ...(data ? { data } : {}) });
      },
    });

    const inboundEvents = new QueueEvents(runtime.queues.calendarInboundQueue.name, {
      connection,
      prefix: queuePrefix,
    });
    const outboundEvents = new QueueEvents(runtime.queues.calendarOutboundQueue.name, {
      connection,
      prefix: queuePrefix,
    });
    const reaperEvents = new QueueEvents(runtime.queues.holdReaperQueue.name, {
      connection,
      prefix: queuePrefix,
    });

    try {
      await Promise.all([
        inboundEvents.waitUntilReady(),
        outboundEvents.waitUntilReady(),
        reaperEvents.waitUntilReady(),
      ]);

      // 1. Deleted connectionId on calendar-inbound -> completes cleanly as skipped (no retry storm)
      const missingConnJob = await runtime.queues.calendarInboundQueue.add("sync-missing", {
        connectionId: "conn_does_not_exist",
      });
      const missingConnResult = await missingConnJob.waitUntilFinished(inboundEvents, 10_000);
      expect(missingConnResult).toMatchObject({
        skipped: true,
        reason: "CONNECTION_NOT_FOUND",
      });

      // 2. Invalid payload (missing connectionId) -> fails immediately with UnrecoverableError (attemptsMade === 1)
      const invalidPayloadJob = await runtime.queues.calendarInboundQueue.add(
        "sync-invalid",
        {},
        { attempts: 3 },
      );
      await expect(invalidPayloadJob.waitUntilFinished(inboundEvents, 10_000)).rejects.toThrow(
        /Missing connectionId/,
      );
      const failedState = await runtime.queues.calendarInboundQueue.getJob(invalidPayloadJob.id!);
      expect(failedState?.attemptsMade).toBe(1);
      expect(logs.some((l) => l.event === "bullmq_job_failed")).toBe(true);

      // 3. Deleted outboxJobId on calendar-outbound -> completes cleanly as skipped
      const missingOutboxJob = await runtime.queues.calendarOutboundQueue.add("outbox-missing", {
        outboxJobId: "outbox_does_not_exist",
      });
      const missingOutboxResult = await missingOutboxJob.waitUntilFinished(outboundEvents, 10_000);
      expect(missingOutboxResult).toMatchObject({
        skipped: true,
        reason: "OUTBOX_JOB_NOT_FOUND",
      });

      // 4. Real hold-expiry-reaper BullMQ job execution
      const reaperJob = await runtime.queues.holdReaperQueue.add("reap-now", {});
      const reaperResult = (await reaperJob.waitUntilFinished(reaperEvents, 10_000)) as {
        batches: number;
      };
      expect(reaperResult.batches).toBeGreaterThanOrEqual(1);
    } finally {
      await Promise.allSettled([
        inboundEvents.close(),
        outboundEvents.close(),
        reaperEvents.close(),
      ]);
      // Clean up isolated BullMQ test keys before closing the queue client
      const redisClient = await runtime.queues.healthQueue.client;
      const keys = await redisClient.keys(`${queuePrefix}:*`);
      if (keys.length > 0) {
        await redisClient.del(...keys);
      }
      // Calling close() twice concurrently must be idempotent and safe
      await Promise.all([runtime.close(), runtime.close()]);
    }
  });
});
