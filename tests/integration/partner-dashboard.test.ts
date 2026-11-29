import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSuiteAvailability } from "@privesauna/booking-engine";
import { decryptSecret, encryptSecret } from "@privesauna/calendar-sync";
import { createPrismaClient, loadAuthPrincipalByUserId } from "@privesauna/db";
import { assertPartnerOrgAccess, localDateStringToDbDate } from "@privesauna/shared";

const dbUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://privesauna:privesauna@localhost:5432/privesauna_test?schema=public";

const prisma = createPrismaClient(dbUrl);
const runId = crypto.randomBytes(4).toString("hex");
const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const ids = {
  ownerA: `p7_owner_a_${runId}`,
  ownerB: `p7_owner_b_${runId}`,
  staffA: `p7_staff_a_${runId}`,
  orgA: `p7_org_a_${runId}`,
  orgB: `p7_org_b_${runId}`,
  locA: `p7_loc_a_${runId}`,
  suiteA: `p7_suite_a_${runId}`,
};

describe("Phase 7 — Partner Dashboard Multi-Tenancy, IBAN Encryption & Schedule Overrides", () => {
  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        {
          id: ids.ownerA,
          email: `p7-owner-a-${runId}@eigensauna.test`,
          name: "Eigenaar A",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
        {
          id: ids.ownerB,
          email: `p7-owner-b-${runId}@eigensauna.test`,
          name: "Eigenaar B",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
        {
          id: ids.staffA,
          email: `p7-staff-a-${runId}@eigensauna.test`,
          name: "Medewerker A",
          platformRole: "CUSTOMER",
          emailVerified: true,
        },
      ],
    });

    await prisma.partnerOrganization.create({
      data: {
        id: ids.orgA,
        slug: `p7-org-a-${runId}`,
        legalName: "Partner A B.V.",
        tradeName: "Partner A Wellness",
        status: "ACTIVE",
        ibanEnc: encryptSecret("NL91ABNA0417164300", TEST_KEY),
      },
    });

    await prisma.partnerOrganization.create({
      data: {
        id: ids.orgB,
        slug: `p7-org-b-${runId}`,
        legalName: "Partner B B.V.",
        tradeName: "Partner B Wellness",
        status: "ACTIVE",
      },
    });

    await prisma.partnerMember.createMany({
      data: [
        { partnerOrgId: ids.orgA, userId: ids.ownerA, role: "OWNER" },
        { partnerOrgId: ids.orgA, userId: ids.staffA, role: "STAFF" },
        { partnerOrgId: ids.orgB, userId: ids.ownerB, role: "OWNER" },
      ],
    });

    await prisma.location.create({
      data: {
        id: ids.locA,
        partnerOrgId: ids.orgA,
        slug: `p7-loc-a-${runId}`,
        name: "Partner A Locatie",
        addressLine1: "Testweg 10",
        postcode: "3511 AA",
        city: "Utrecht",
        status: "ACTIVE",
      },
    });

    await prisma.suite.create({
      data: {
        id: ids.suiteA,
        locationId: ids.locA,
        slug: "suite-a",
        name: "Suite A",
        basePriceCents: 12500,
        status: "ACTIVE",
      },
    });

    await prisma.suiteDurationOption.create({
      data: {
        suiteId: ids.suiteA,
        durationMins: 120,
        priceCents: 12500,
        includedGuests: 2,
        extraGuestPriceCents: 2000,
      },
    });

    for (let day = 1; day <= 7; day++) {
      await prisma.suiteWeeklySchedule.create({
        data: {
          suiteId: ids.suiteA,
          dayOfWeek: day,
          openLocalTime: "10:00",
          closeLocalTime: "20:00",
          isClosed: false,
        },
      });
    }
  });

  afterAll(async () => {
    await prisma.location.deleteMany({ where: { id: ids.locA } });
    await prisma.partnerOrganization.deleteMany({ where: { id: { in: [ids.orgA, ids.orgB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.ownerA, ids.ownerB, ids.staffA] } } });
    await prisma.$disconnect();
  });

  it("enforces strict tenant isolation and role boundaries between partner orgs", async () => {
    const [principalA, principalB, staffPrincipal] = await Promise.all([
      loadAuthPrincipalByUserId(ids.ownerA, prisma),
      loadAuthPrincipalByUserId(ids.ownerB, prisma),
      loadAuthPrincipalByUserId(ids.staffA, prisma),
    ]);

    expect(assertPartnerOrgAccess(principalA, ids.orgA, ["OWNER", "MANAGER"]).role).toBe("OWNER");

    // Partner B cannot access Partner A's org
    expect(() => assertPartnerOrgAccess(principalB, ids.orgA)).toThrow(/Geen toegang/);

    // STAFF in Partner A can read/manage bookings, but cannot edit locations/suites (OWNER/MANAGER only)
    expect(assertPartnerOrgAccess(staffPrincipal, ids.orgA).role).toBe("STAFF");
    expect(() => assertPartnerOrgAccess(staffPrincipal, ids.orgA, ["OWNER", "MANAGER"])).toThrow(
      /Onvoldoende partnerrechten/,
    );
  });

  it("encrypts partner IBAN at rest and decrypts accurately", async () => {
    const org = await prisma.partnerOrganization.findUniqueOrThrow({ where: { id: ids.orgA } });
    expect(org.ibanEnc).toBeTruthy();
    expect(org.ibanEnc).not.toContain("NL91ABNA0417164300");
    expect(decryptSecret(org.ibanEnc!, TEST_KEY)).toBe("NL91ABNA0417164300");
  });

  it("blocks booking slots on holiday date overrides while leaving adjacent dates bookable", async () => {
    const holidayDate = "2026-12-25";
    const normalDate = "2026-12-26";
    const now = new Date("2026-12-20T09:00:00.000Z");

    await prisma.suiteAvailabilityOverride.create({
      data: {
        suiteId: ids.suiteA,
        localDate: localDateStringToDbDate(holidayDate),
        isClosed: true,
        reason: "Eerste Kerstdag",
      },
    });

    const holidayAvail = await getSuiteAvailability({
      suiteId: ids.suiteA,
      localDate: holidayDate,
      durationMins: 120,
      now,
      client: prisma,
    });
    expect(holidayAvail.bookable).toBe(false);
    expect(holidayAvail.unavailableReason).toBe("CLOSED_ON_DATE");
    expect(holidayAvail.slots).toHaveLength(0);

    const normalAvail = await getSuiteAvailability({
      suiteId: ids.suiteA,
      localDate: normalDate,
      durationMins: 120,
      now,
      client: prisma,
    });
    expect(normalAvail.bookable).toBe(true);
    expect(normalAvail.slots.length).toBeGreaterThan(0);
  });
});
