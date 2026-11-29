import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@privesauna/db";
import {
  ConsoleEmailAdapter,
  sendTransactionalNotification,
  sweepDueNotifications,
} from "@privesauna/notifications";
import { assertAdminAccess } from "@privesauna/shared";

const dbUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";

const prisma = createPrismaClient(dbUrl);
const runId = crypto.randomBytes(4).toString("hex");
const tag = `p8_${runId}`;
const ids = {
  org: `p8_org_${runId}`,
  loc: `p8_loc_${runId}`,
  suite: `p8_suite_${runId}`,
};
const createdBookingIds: string[] = [];
const createdNotificationKeys: string[] = [];

beforeAll(async () => {
  await prisma.partnerOrganization.create({
    data: {
      id: ids.org,
      slug: `p8-org-${runId}`,
      legalName: "Phase 8 Test Partner B.V.",
      tradeName: "Phase 8 Wellness",
      status: "ACTIVE",
    },
  });

  await prisma.location.create({
    data: {
      id: ids.loc,
      partnerOrgId: ids.org,
      slug: `p8-loc-${runId}`,
      name: "Phase 8 Test Locatie",
      addressLine1: "Notificatieweg 8",
      postcode: "3511 BB",
      city: "Utrecht",
      status: "ACTIVE",
    },
  });

  await prisma.suite.create({
    data: {
      id: ids.suite,
      locationId: ids.loc,
      slug: `p8-suite-${runId}`,
      name: "Phase 8 Test Suite",
      basePriceCents: 12000,
      status: "ACTIVE",
    },
  });
});

afterAll(async () => {
  await prisma.notificationLog.deleteMany({
    where: {
      OR: [
        { idempotencyKey: { in: createdNotificationKeys } },
        ...(createdBookingIds.length > 0 ? [{ bookingId: { in: createdBookingIds } }] : []),
      ],
    },
  });
  if (createdBookingIds.length > 0) {
    await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
  }
  await prisma.suite.deleteMany({ where: { id: ids.suite } });
  await prisma.location.deleteMany({ where: { id: ids.loc } });
  await prisma.partnerOrganization.deleteMany({ where: { id: ids.org } });
  await prisma.$disconnect();
});

describe("Phase 8: Admin RBAC & Idempotent Notification Sweep", () => {
  it("enforces admin RBAC and blocks customer/partner roles", () => {
    expect(() =>
      assertAdminAccess({
        userId: "u-cust",
        email: "cust@eigensauna.local",
        platformRole: "CUSTOMER",
        mfaEnabled: false,
        partnerMemberships: [],
      }),
    ).toThrow();

    const ok = assertAdminAccess({
      userId: "u-admin",
      email: "admin@eigensauna.local",
      platformRole: "ADMIN",
      mfaEnabled: true,
      partnerMemberships: [],
    });
    expect(ok.platformRole).toBe("ADMIN");
  });

  it("persists and deduplicates transactional notifications in console mode", async () => {
    const adapter = new ConsoleEmailAdapter();
    const key = `test-dedupe:${tag}`;
    createdNotificationKeys.push(key);

    const first = await sendTransactionalNotification({
      idempotencyKey: key,
      templateKey: "PARTNER_LOCATION_APPROVED",
      locale: "nl",
      recipientEmail: "partner-test@eigensauna.local",
      recipientName: "Test Partner",
      payload: { locationName: "Veluwe Test Sauna" },
      client: prisma,
      adapter,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.log.status).toBe("SUPPRESSED");
    expect(first.log.provider).toBe("console");
    expect(adapter.getOutbox()).toHaveLength(1);

    const second = await sendTransactionalNotification({
      idempotencyKey: key,
      templateKey: "PARTNER_LOCATION_APPROVED",
      locale: "nl",
      recipientEmail: "partner-test@eigensauna.local",
      recipientName: "Test Partner",
      payload: { locationName: "Veluwe Test Sauna" },
      client: prisma,
      adapter,
    });
    expect(second.deduplicated).toBe(true);
    expect(second.log.id).toBe(first.log.id);
    expect(adapter.getOutbox()).toHaveLength(1);
  });

  it("sweeps 24h reminders, 2h reminders, and post-visit review invites idempotently", async () => {
    const now = new Date("2027-03-10T10:00:00Z");

    const b24 = await prisma.booking.create({
      data: {
        bookingNumber: `ES-24H-${tag}`,
        suiteId: ids.suite,
        locationId: ids.loc,
        partnerOrgId: ids.org,
        customerName: "Gast 24h",
        customerEmail: `gast24-${tag}@eigensauna.local`,
        status: "CONFIRMED",
        guestStartUtc: new Date(now.getTime() + 24 * 60 * 60_000),
        guestEndUtc: new Date(now.getTime() + 26 * 60 * 60_000),
        effectiveStartUtc: new Date(now.getTime() + 24 * 60 * 60_000),
        effectiveEndUtc: new Date(now.getTime() + 26 * 60 * 60_000 + 30 * 60_000),
        durationMins: 120,
        guestCount: 2,
        subtotalCents: 12000,
        vatCents: 2520,
        totalCents: 14520,
        cancellationPolicySnapshotJson: { freeCancellationHours: 48 },
        idempotencyKey: `idem-24h-${tag}`,
      },
    });
    const b2 = await prisma.booking.create({
      data: {
        bookingNumber: `ES-2H-${tag}`,
        suiteId: ids.suite,
        locationId: ids.loc,
        partnerOrgId: ids.org,
        customerName: "Gast 2h",
        customerEmail: `gast2-${tag}@eigensauna.local`,
        status: "CONFIRMED",
        guestStartUtc: new Date(now.getTime() + 120 * 60_000),
        guestEndUtc: new Date(now.getTime() + 240 * 60_000),
        effectiveStartUtc: new Date(now.getTime() + 120 * 60_000),
        effectiveEndUtc: new Date(now.getTime() + 270 * 60_000),
        durationMins: 120,
        guestCount: 2,
        subtotalCents: 12000,
        vatCents: 2520,
        totalCents: 14520,
        cancellationPolicySnapshotJson: { freeCancellationHours: 48 },
        idempotencyKey: `idem-2h-${tag}`,
      },
    });
    const bRev = await prisma.booking.create({
      data: {
        bookingNumber: `ES-REV-${tag}`,
        suiteId: ids.suite,
        locationId: ids.loc,
        partnerOrgId: ids.org,
        customerName: "Gast Review",
        customerEmail: `gastrev-${tag}@eigensauna.local`,
        status: "COMPLETED",
        guestStartUtc: new Date(now.getTime() - 6 * 60 * 60_000),
        guestEndUtc: new Date(now.getTime() - 4 * 60 * 60_000),
        effectiveStartUtc: new Date(now.getTime() - 6 * 60 * 60_000),
        effectiveEndUtc: new Date(now.getTime() - 3.5 * 60 * 60_000),
        durationMins: 120,
        guestCount: 2,
        subtotalCents: 12000,
        vatCents: 2520,
        totalCents: 14520,
        cancellationPolicySnapshotJson: { freeCancellationHours: 48 },
        idempotencyKey: `idem-rev-${tag}`,
      },
    });
    createdBookingIds.push(b24.id, b2.id, bRev.id);

    const adapter = new ConsoleEmailAdapter();
    const firstSweep = await sweepDueNotifications({ now, client: prisma, adapter });
    expect(firstSweep.reminders24hSent).toBeGreaterThanOrEqual(1);
    expect(firstSweep.reminders2hSent).toBeGreaterThanOrEqual(1);
    expect(firstSweep.reviewInvitesSent).toBeGreaterThanOrEqual(1);

    // Second sweep at the same timestamp must send zero duplicates
    const secondSweep = await sweepDueNotifications({ now, client: prisma, adapter });
    expect(secondSweep.reminders24hSent).toBe(0);
    expect(secondSweep.reminders2hSent).toBe(0);
    expect(secondSweep.reviewInvitesSent).toBe(0);
  });
});
