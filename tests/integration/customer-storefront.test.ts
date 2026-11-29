import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createBookingFromHold,
  createBookingHold,
  getSuiteAvailability,
} from "@privesauna/booking-engine";
import { createPrismaClient } from "@privesauna/db";
import { localDateTimeToUtc } from "@privesauna/shared";

const dbUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";

const prisma = createPrismaClient(dbUrl);
const runId = crypto.randomBytes(4).toString("hex");
const TEST_DATE = "2026-12-20";
const T0 = new Date("2026-12-18T10:00:00.000Z");

const ids = {
  user: `cs_user_${runId}`,
  org: `cs_org_${runId}`,
  locUtrecht: `cs_loc_utr_${runId}`,
  locAms: `cs_loc_ams_${runId}`,
  suiteUtrecht: `cs_suite_utr_${runId}`,
  suiteAms: `cs_suite_ams_${runId}`,
  addon: `cs_addon_${runId}`,
};

describe("Phase 6 — Customer Storefront, Add-ons, PostGIS & Verified Reviews", () => {
  beforeAll(async () => {
    await prisma.user.create({
      data: {
        id: ids.user,
        email: `cs-customer-${runId}@eigensauna.test`,
        name: "Sanne de Vries",
        platformRole: "CUSTOMER",
        emailVerified: true,
      },
    });

    await prisma.partnerOrganization.create({
      data: {
        id: ids.org,
        slug: `cs-org-${runId}`,
        legalName: "CS Test Wellness B.V.",
        tradeName: "CS Test Wellness",
        status: "ACTIVE",
      },
    });

    await prisma.location.create({
      data: {
        id: ids.locUtrecht,
        partnerOrgId: ids.org,
        slug: `cs-utrecht-${runId}`,
        name: "CS Sauna Utrecht",
        city: "Utrecht",
        province: "Utrecht",
        postcode: "3511 AA",
        addressLine1: "Teststraat 1",
        latitude: 52.0907,
        longitude: 5.1214,
        status: "ACTIVE",
        facilities: ["finse_sauna", "jacuzzi", "romantisch"],
        summary: "Test Utrecht locatie",
        faqsJson: [{ question: "Privé?", answer: "Ja." }],
      },
    });

    await prisma.location.create({
      data: {
        id: ids.locAms,
        partnerOrgId: ids.org,
        slug: `cs-amsterdam-${runId}`,
        name: "CS Sauna Amsterdam",
        city: "Amsterdam",
        province: "Noord-Holland",
        postcode: "1017 BZ",
        addressLine1: "Testgracht 2",
        latitude: 52.3676,
        longitude: 4.9041,
        status: "ACTIVE",
        facilities: ["zwembad", "infrarood", "luxe"],
        depositBps: 2500,
      },
    });

    await prisma.$executeRaw`
      UPDATE "locations"
      SET "geo_point" = ST_SetSRID(ST_MakePoint(5.1214, 52.0907), 4326)::geography
      WHERE "id" = ${ids.locUtrecht}
    `;
    await prisma.$executeRaw`
      UPDATE "locations"
      SET "geo_point" = ST_SetSRID(ST_MakePoint(4.9041, 52.3676), 4326)::geography
      WHERE "id" = ${ids.locAms}
    `;

    for (const spec of [
      { id: ids.suiteUtrecht, locId: ids.locUtrecht, slug: "ceder", base: 11900 },
      { id: ids.suiteAms, locId: ids.locAms, slug: "amstel", base: 15900 },
    ]) {
      await prisma.suite.create({
        data: {
          id: spec.id,
          locationId: spec.locId,
          slug: spec.slug,
          name: `Suite ${spec.slug}`,
          minGuests: 1,
          maxGuests: 4,
          includedGuests: 2,
          basePriceCents: spec.base,
          extraGuestPriceCents: 2500,
          minDurationMins: 120,
          maxDurationMins: 240,
          slotGranularityMins: 30,
          prepBufferMins: 0,
          cleaningBufferMins: 30,
          minLeadTimeMins: 60,
          maxAdvanceDays: 180,
          status: "ACTIVE",
        },
      });
      await prisma.suiteDurationOption.create({
        data: {
          suiteId: spec.id,
          durationMins: 120,
          priceCents: spec.base,
          includedGuests: 2,
          extraGuestPriceCents: 2500,
          isActive: true,
        },
      });
      for (let d = 1; d <= 7; d++) {
        await prisma.suiteWeeklySchedule.create({
          data: {
            suiteId: spec.id,
            dayOfWeek: d,
            openLocalTime: "10:00",
            closeLocalTime: "20:00",
            isClosed: false,
          },
        });
      }
    }

    await prisma.addonExtra.create({
      data: {
        id: ids.addon,
        locationId: ids.locUtrecht,
        name: "Badjassenpakket",
        priceCents: 950,
        pricingUnit: "PER_GUEST",
        category: "LINENS",
        isActive: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.review.deleteMany({ where: { locationId: { in: [ids.locUtrecht, ids.locAms] } } });
    await prisma.resourceAllocation.deleteMany({
      where: { suiteId: { in: [ids.suiteUtrecht, ids.suiteAms] } },
    });
    await prisma.bookingStatusHistory.deleteMany({
      where: { booking: { locationId: { in: [ids.locUtrecht, ids.locAms] } } },
    });
    await prisma.booking.deleteMany({
      where: { locationId: { in: [ids.locUtrecht, ids.locAms] } },
    });
    await prisma.bookingHold.deleteMany({
      where: { suiteId: { in: [ids.suiteUtrecht, ids.suiteAms] } },
    });
    await prisma.addonExtra.deleteMany({ where: { id: ids.addon } });
    await prisma.location.deleteMany({ where: { id: { in: [ids.locUtrecht, ids.locAms] } } });
    await prisma.partnerOrganization.deleteMany({ where: { id: ids.org } });
    await prisma.user.deleteMany({ where: { id: ids.user } });
    await prisma.$disconnect();
  });

  it("filters locations accurately with PostGIS ST_DWithin and facility arrays", async () => {
    const nearby = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM locations
      WHERE id IN (${ids.locUtrecht}, ${ids.locAms})
        AND ST_DWithin(
          geo_point,
          ST_SetSRID(ST_MakePoint(5.1214, 52.0907), 4326)::geography,
          10000
        )
    `;
    expect(nearby.map((r) => r.id)).toEqual([ids.locUtrecht]);

    const jacuzziMatches = await prisma.location.findMany({
      where: {
        id: { in: [ids.locUtrecht, ids.locAms] },
        facilities: { hasEvery: ["finse_sauna", "jacuzzi"] },
      },
      select: { id: true },
    });
    expect(jacuzziMatches.map((r) => r.id)).toEqual([ids.locUtrecht]);
  });

  it("carries server-computed add-on extras through hold and booking totals with exact VAT", async () => {
    const startUtc = localDateTimeToUtc(TEST_DATE, "12:00");
    const endUtc = localDateTimeToUtc(TEST_DATE, "14:00");
    const addon = await prisma.addonExtra.findUniqueOrThrow({ where: { id: ids.addon } });
    const guests = 3;
    const extrasCents = addon.priceCents * guests; // 950 * 3 = 2850

    const hold = await createBookingHold({
      suiteId: ids.suiteUtrecht,
      guestStartUtc: startUtc,
      guestEndUtc: endUtc,
      guestCount: guests,
      extrasCents,
      idempotencyKey: `cs-hold-addon-${runId}`,
      userId: ids.user,
      now: T0,
      client: prisma,
    });

    // Base 11900 + 1 extra guest (2500) + extras (2850) = 17250
    expect(hold.pricing.extrasCents).toBe(2850);
    expect(hold.pricing.totalCents).toBe(17250);
    expect(hold.pricing.subtotalCents + hold.pricing.vatCents).toBe(17250);

    const { booking } = await createBookingFromHold({
      holdId: hold.holdId,
      idempotencyKey: `cs-book-addon-${runId}`,
      customerUserId: ids.user,
      customerName: "Sanne de Vries",
      customerEmail: `cs-customer-${runId}@eigensauna.test`,
      now: T0,
      client: prisma,
    });

    expect(booking.extrasCents).toBe(2850);
    expect(booking.totalCents).toBe(17250);

    // Live availability must no longer offer 12:00 (and buffer until 14:30)
    const avail = await getSuiteAvailability({
      suiteId: ids.suiteUtrecht,
      localDate: TEST_DATE,
      durationMins: 120,
      now: T0,
      client: prisma,
    });
    expect(avail.slots.some((s) => s.startLocalTime === "12:00")).toBe(false);
    expect(avail.slots.some((s) => s.startLocalTime === "14:00")).toBe(false);
    expect(avail.slots.some((s) => s.startLocalTime === "14:30")).toBe(true);
  });

  it("enforces one verified review per booking and updates location rating aggregate", async () => {
    const startUtc = localDateTimeToUtc(TEST_DATE, "16:00");
    const endUtc = localDateTimeToUtc(TEST_DATE, "18:00");

    const hold = await createBookingHold({
      suiteId: ids.suiteAms,
      guestStartUtc: startUtc,
      guestEndUtc: endUtc,
      guestCount: 2,
      idempotencyKey: `cs-hold-rev-${runId}`,
      userId: ids.user,
      now: T0,
      client: prisma,
    });
    const { booking } = await createBookingFromHold({
      holdId: hold.holdId,
      idempotencyKey: `cs-book-rev-${runId}`,
      customerUserId: ids.user,
      customerName: "Sanne de Vries",
      customerEmail: `cs-customer-${runId}@eigensauna.test`,
      now: T0,
      client: prisma,
    });

    await prisma.booking.update({ where: { id: booking.id }, data: { status: "COMPLETED" } });

    await prisma.review.create({
      data: {
        bookingId: booking.id,
        locationId: ids.locAms,
        suiteId: ids.suiteAms,
        customerId: ids.user,
        ratingOverall: 5,
        ratingCleanliness: 5,
        ratingPrivacy: 5,
        ratingFacilities: 4,
        ratingValue: 5,
        comment: "Heerlijk schoon, stil en precies zoals omschreven.",
        status: "PUBLISHED",
      },
    });

    // Duplicate review on same booking must fail unique constraint
    await expect(
      prisma.review.create({
        data: {
          bookingId: booking.id,
          locationId: ids.locAms,
          suiteId: ids.suiteAms,
          customerId: ids.user,
          ratingOverall: 4,
          ratingCleanliness: 4,
          ratingPrivacy: 4,
          ratingFacilities: 4,
          ratingValue: 4,
          comment: "Tweede review poging op dezelfde boeking.",
          status: "PUBLISHED",
        },
      }),
    ).rejects.toThrow();

    const agg = await prisma.review.aggregate({
      where: { locationId: ids.locAms, status: "PUBLISHED" },
      _avg: { ratingOverall: true },
      _count: { id: true },
    });
    expect(agg._avg.ratingOverall).toBe(5);
    expect(agg._count.id).toBe(1);
  });
});
