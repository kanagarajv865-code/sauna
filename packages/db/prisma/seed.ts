import { PrismaClient, type Prisma } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import {
  localDateTimeToUtc,
  utcToLocalDateString,
} from "@privesauna/shared";
import {
  buildSeedBookingFinancials,
  buildSeedCancellationPolicySnapshot,
  isValidCancellationPolicySnapshot,
  type SeedCancellationPolicyType,
} from "./seed-helpers";

const prisma = new PrismaClient();

/**
 * Local development synthetic seed (Phases 2–6).
 * Uses clearly synthetic placeholder accounts and venues only — zero competitor data,
 * zero real customer PII, zero fake reviews or fake availability.
 */
const DEV_DEFAULT_PASSWORD = "LocalDevPassword123!";

async function upsertUserWithCredential(input: {
  id: string;
  email: string;
  name: string;
  platformRole: "CUSTOMER" | "ADMIN" | "SUPER_ADMIN" | "SUPPORT" | "FINANCE";
  mfaEnabled?: boolean;
}) {
  const passwordHash = await hashPassword(DEV_DEFAULT_PASSWORD);

  const user = await prisma.user.upsert({
    where: { email: input.email },
    update: {
      name: input.name,
      platformRole: input.platformRole,
      mfaEnabled: input.mfaEnabled ?? false,
      emailVerified: true,
    },
    create: {
      id: input.id,
      email: input.email,
      name: input.name,
      platformRole: input.platformRole,
      mfaEnabled: input.mfaEnabled ?? false,
      emailVerified: true,
      locale: "nl",
    },
  });

  await prisma.account.upsert({
    where: {
      providerId_accountId: {
        providerId: "credential",
        accountId: user.id,
      },
    },
    update: {
      password: passwordHash,
    },
    create: {
      providerId: "credential",
      accountId: user.id,
      userId: user.id,
      password: passwordHash,
    },
  });

  return user;
}

interface SeedSuiteSpec {
  id: string;
  slug: string;
  name: string;
  description: string;
  facilities: string[];
  minGuests: number;
  maxGuests: number;
  includedGuests: number;
  basePriceCents: number;
  extraGuestPriceCents: number;
}

interface SeedLocationSpec {
  id: string;
  partnerOrgId: string;
  slug: string;
  name: string;
  city: string;
  province: string;
  postcode: string;
  addressLine1: string;
  latitude: number;
  longitude: number;
  cancellationPolicyType: "FLEXIBLE" | "MODERATE" | "STRICT";
  depositBps: number;
  featuredRank: number;
  summary: string;
  description: string;
  directions: string;
  facilities: string[];
  faqs: Array<{ question: string; answer: string }>;
  suites: SeedSuiteSpec[];
  extras: Array<{
    id: string;
    name: string;
    description: string;
    priceCents: number;
    pricingUnit: "PER_BOOKING" | "PER_GUEST";
    category: "ROMANTIC" | "MASSAGE" | "FOOD_DRINK" | "LINENS" | "OTHER";
  }>;
}

async function seedLocationBundle(spec: SeedLocationSpec) {
  const location = await prisma.location.upsert({
    where: { slug: spec.slug },
    update: {
      name: spec.name,
      city: spec.city,
      province: spec.province,
      postcode: spec.postcode,
      addressLine1: spec.addressLine1,
      latitude: spec.latitude,
      longitude: spec.longitude,
      cancellationPolicyType: spec.cancellationPolicyType,
      depositBps: spec.depositBps,
      featuredRank: spec.featuredRank,
      summary: spec.summary,
      description: spec.description,
      directions: spec.directions,
      facilities: spec.facilities,
      faqsJson: spec.faqs,
      status: "ACTIVE",
    },
    create: {
      id: spec.id,
      partnerOrgId: spec.partnerOrgId,
      slug: spec.slug,
      name: spec.name,
      city: spec.city,
      province: spec.province,
      countryCode: "NL",
      postcode: spec.postcode,
      addressLine1: spec.addressLine1,
      latitude: spec.latitude,
      longitude: spec.longitude,
      timezone: "Europe/Amsterdam",
      status: "ACTIVE",
      cancellationPolicyType: spec.cancellationPolicyType,
      depositBps: spec.depositBps,
      featuredRank: spec.featuredRank,
      summary: spec.summary,
      description: spec.description,
      directions: spec.directions,
      facilities: spec.facilities,
      faqsJson: spec.faqs,
    },
  });

  await prisma.$executeRaw`
    UPDATE "locations"
    SET "geo_point" = ST_SetSRID(ST_MakePoint(${spec.longitude}, ${spec.latitude}), 4326)::geography
    WHERE "id" = ${location.id}
  `;

  const suitesBySlug = new Map<string, { id: string; slug: string; cleaningBufferMins: number }>();

  for (const s of spec.suites) {
    const suite = await prisma.suite.upsert({
      where: {
        locationId_slug: {
          locationId: location.id,
          slug: s.slug,
        },
      },
      update: {
        name: s.name,
        description: s.description,
        facilities: s.facilities,
        minGuests: s.minGuests,
        maxGuests: s.maxGuests,
        includedGuests: s.includedGuests,
        basePriceCents: s.basePriceCents,
        extraGuestPriceCents: s.extraGuestPriceCents,
        status: "ACTIVE",
      },
      create: {
        id: s.id,
        locationId: location.id,
        slug: s.slug,
        name: s.name,
        description: s.description,
        facilities: s.facilities,
        minGuests: s.minGuests,
        maxGuests: s.maxGuests,
        includedGuests: s.includedGuests,
        basePriceCents: s.basePriceCents,
        extraGuestPriceCents: s.extraGuestPriceCents,
        minDurationMins: 120,
        maxDurationMins: 240,
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 180,
        externalCalendarStalenessMins: 30,
        status: "ACTIVE",
      },
    });
    suitesBySlug.set(suite.slug, {
      id: suite.id,
      slug: suite.slug,
      cleaningBufferMins: suite.cleaningBufferMins,
    });

    for (const option of [
      { durationMins: 120, priceCents: suite.basePriceCents },
      { durationMins: 180, priceCents: suite.basePriceCents + 4500 },
      { durationMins: 240, priceCents: suite.basePriceCents + 8500 },
    ]) {
      await prisma.suiteDurationOption.upsert({
        where: {
          suiteId_durationMins: {
            suiteId: suite.id,
            durationMins: option.durationMins,
          },
        },
        update: {
          priceCents: option.priceCents,
          includedGuests: suite.includedGuests,
          extraGuestPriceCents: suite.extraGuestPriceCents,
          isActive: true,
        },
        create: {
          suiteId: suite.id,
          durationMins: option.durationMins,
          priceCents: option.priceCents,
          includedGuests: suite.includedGuests,
          extraGuestPriceCents: suite.extraGuestPriceCents,
          isActive: true,
        },
      });
    }

    for (let dayOfWeek = 1; dayOfWeek <= 7; dayOfWeek++) {
      await prisma.suiteWeeklySchedule.upsert({
        where: {
          suiteId_dayOfWeek: {
            suiteId: suite.id,
            dayOfWeek,
          },
        },
        update: {
          isClosed: false,
          openLocalTime: "09:00",
          closeLocalTime: "23:00",
        },
        create: {
          suiteId: suite.id,
          dayOfWeek,
          isClosed: false,
          openLocalTime: "09:00",
          closeLocalTime: "23:00",
        },
      });
    }
  }

  for (let i = 0; i < spec.extras.length; i++) {
    const extra = spec.extras[i]!;
    await prisma.addonExtra.upsert({
      where: { id: extra.id },
      update: {
        name: extra.name,
        description: extra.description,
        priceCents: extra.priceCents,
        pricingUnit: extra.pricingUnit,
        category: extra.category,
        isActive: true,
        sortOrder: i,
      },
      create: {
        id: extra.id,
        locationId: location.id,
        name: extra.name,
        description: extra.description,
        priceCents: extra.priceCents,
        pricingUnit: extra.pricingUnit,
        category: extra.category,
        isActive: true,
        sortOrder: i,
      },
    });
  }

  return { location, suitesBySlug };
}

interface SeedSampleBookingSpec {
  id: string;
  allocationId: string;
  paymentId: string;
  bookingNumber: string;
  suiteId: string;
  locationId: string;
  partnerOrgId: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  status: "CONFIRMED" | "COMPLETED";
  dayOffsetFromToday: number;
  startLocalTime: string;
  durationMins: number;
  cleaningBufferMins: number;
  guestCount: number;
  baseWithGuestsTotalCents: number;
  extrasCents: number;
  cancellationPolicyType: SeedCancellationPolicyType;
}

async function nextSeedInvoiceNumber(tx: Prisma.TransactionClient, year: number): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_number: number }>>`
    INSERT INTO "invoice_sequences" ("year", "last_number")
    VALUES (${year}, 1)
    ON CONFLICT ("year") DO UPDATE SET "last_number" = "invoice_sequences"."last_number" + 1
    RETURNING "last_number"
  `;
  const lastNumber = rows[0]?.last_number ?? 1;
  return `PS-${year}-${String(lastNumber).padStart(6, "0")}`;
}

async function ensureSeedSettlement(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    partnerOrgId: string;
    subtotalCents: number;
    vatCents: number;
    totalCents: number;
    commissionCents: number;
    partnerNetCents: number;
    vatRateBps: number;
    guestEndUtc: Date;
    now: Date;
  },
) {
  const existingLine = await tx.payoutLineItem.findFirst({
    where: { bookingId: input.bookingId, lineType: "BOOKING_NET" },
    select: { id: true },
  });
  if (!existingLine) {
    await tx.payoutLineItem.create({
      data: {
        partnerOrgId: input.partnerOrgId,
        bookingId: input.bookingId,
        lineType: "BOOKING_NET",
        grossCents: input.subtotalCents,
        commissionCents: input.commissionCents,
        refundCents: 0,
        netCents: input.partnerNetCents,
        eligibleAt: input.guestEndUtc,
        createdAt: input.now,
      },
    });
  }

  const existingInvoice = await tx.invoice.findFirst({
    where: { bookingId: input.bookingId, invoiceType: "CUSTOMER_BOOKING" },
    select: { id: true },
  });
  if (!existingInvoice) {
    const invoiceNumber = await nextSeedInvoiceNumber(tx, input.now.getUTCFullYear());
    await tx.invoice.create({
      data: {
        invoiceNumber,
        invoiceType: "CUSTOMER_BOOKING",
        bookingId: input.bookingId,
        refundId: null,
        partnerOrgId: null,
        subtotalCents: input.subtotalCents,
        vatCents: input.vatCents,
        totalCents: input.totalCents,
        vatBreakdownJson: [
          {
            rateBps: input.vatRateBps,
            baseCents: input.subtotalCents,
            vatCents: input.vatCents,
          },
        ],
        issuedAt: input.now,
        createdAt: input.now,
      },
    });
  }
}

async function seedSampleBooking(spec: SeedSampleBookingSpec) {
  const financials = buildSeedBookingFinancials({
    baseWithGuestsTotalCents: spec.baseWithGuestsTotalCents,
    extrasCents: spec.extrasCents,
  });
  const policySnapshot = buildSeedCancellationPolicySnapshot(spec.cancellationPolicyType);

  const existing = await prisma.booking.findFirst({
    where: {
      OR: [{ id: spec.id }, { bookingNumber: spec.bookingNumber }],
    },
    include: { refunds: { select: { id: true } } },
  });

  if (existing) {
    const now = new Date();
    const needsPolicyRepair = !isValidCancellationPolicySnapshot(
      existing.cancellationPolicySnapshotJson,
    );
    const needsBalanceRepair =
      existing.refunds.length === 0 &&
      existing.subtotalCents + existing.vatCents !== existing.totalCents;

    await prisma.$transaction(async (tx) => {
      if (needsPolicyRepair || needsBalanceRepair) {
        await tx.booking.update({
          where: { id: existing.id },
          data: {
            ...(needsPolicyRepair
              ? {
                  cancellationPolicySnapshotJson:
                    policySnapshot as unknown as Prisma.InputJsonValue,
                }
              : {}),
            ...(needsBalanceRepair
              ? {
                  subtotalCents: financials.subtotalCents,
                  vatCents: financials.vatCents,
                  totalCents: financials.totalCents,
                  commissionRateBps: financials.commissionRateBps,
                  commissionCents: financials.commissionCents,
                  partnerNetCents: financials.partnerNetCents,
                }
              : {}),
          },
        });
      }

      if (
        (existing.status === "CONFIRMED" || existing.status === "COMPLETED") &&
        existing.amountPaidCents >= existing.totalCents
      ) {
        const effectiveFinancials = needsBalanceRepair
          ? financials
          : {
              subtotalCents: existing.subtotalCents,
              vatCents: existing.vatCents,
              totalCents: existing.totalCents,
              commissionCents: existing.commissionCents,
              partnerNetCents: existing.partnerNetCents,
              vatRateBps: financials.vatRateBps,
            };
        await ensureSeedSettlement(tx, {
          bookingId: existing.id,
          partnerOrgId: existing.partnerOrgId,
          subtotalCents: effectiveFinancials.subtotalCents,
          vatCents: effectiveFinancials.vatCents,
          totalCents: effectiveFinancials.totalCents,
          commissionCents: effectiveFinancials.commissionCents,
          partnerNetCents: effectiveFinancials.partnerNetCents,
          vatRateBps: effectiveFinancials.vatRateBps,
          guestEndUtc: existing.guestEndUtc,
          now,
        });
      }
    });
    return;
  }

  const now = new Date();
  const targetDate = new Date(now.getTime() + spec.dayOffsetFromToday * 86_400_000);
  const localDate = utcToLocalDateString(targetDate);
  const guestStartUtc = localDateTimeToUtc(localDate, spec.startLocalTime);
  const guestEndUtc = new Date(guestStartUtc.getTime() + spec.durationMins * 60_000);
  const effectiveStartUtc = guestStartUtc;
  const effectiveEndUtc = new Date(guestEndUtc.getTime() + spec.cleaningBufferMins * 60_000);
  const allocationStatus = spec.status === "CONFIRMED" ? "ACTIVE" : "RELEASED";

  await prisma.$transaction(async (tx) => {
    await tx.booking.create({
      data: {
        id: spec.id,
        bookingNumber: spec.bookingNumber,
        suiteId: spec.suiteId,
        locationId: spec.locationId,
        partnerOrgId: spec.partnerOrgId,
        customerId: spec.customerId,
        customerName: spec.customerName,
        customerEmail: spec.customerEmail,
        customerPhone: "+31 6 12345678",
        source: "WEB",
        status: spec.status,
        guestStartUtc,
        guestEndUtc,
        effectiveStartUtc,
        effectiveEndUtc,
        durationMins: spec.durationMins,
        guestCount: spec.guestCount,
        subtotalCents: financials.subtotalCents,
        extrasCents: financials.extrasCents,
        discountCents: 0,
        vatCents: financials.vatCents,
        totalCents: financials.totalCents,
        cancellationPolicySnapshotJson: policySnapshot as unknown as Prisma.InputJsonValue,
        idempotencyKey: `seed_idem_${spec.bookingNumber}`,
        depositDueCents: 0,
        amountPaidCents: financials.totalCents,
        commissionRateBps: financials.commissionRateBps,
        commissionCents: financials.commissionCents,
        partnerNetCents: financials.partnerNetCents,
      },
    });

    await tx.$executeRaw`
      INSERT INTO "resource_allocations" (
        "id",
        "suite_id",
        "kind",
        "status",
        "guest_start_utc",
        "guest_end_utc",
        "occupied_range",
        "booking_id",
        "created_by_user_id",
        "created_at",
        "updated_at"
      ) VALUES (
        ${spec.allocationId},
        ${spec.suiteId},
        'BOOKING'::"AllocationKind",
        ${allocationStatus}::"AllocationStatus",
        ${guestStartUtc},
        ${guestEndUtc},
        tstzrange(${effectiveStartUtc}::timestamptz, ${effectiveEndUtc}::timestamptz, '[)'),
        ${spec.id},
        ${spec.customerId},
        NOW(),
        NOW()
      )
    `;

    await tx.payment.create({
      data: {
        id: spec.paymentId,
        bookingId: spec.id,
        provider: "stub",
        externalPaymentId: `tr_demo_${spec.bookingNumber.toLowerCase()}`,
        paymentType: "FULL",
        status: "PAID",
        amountCents: financials.totalCents,
        currency: "EUR",
        method: "ideal",
        idempotencyKey: `seed_pay_${spec.bookingNumber}`,
        paidAt: new Date(now.getTime() - 3_600_000),
      },
    });

    await ensureSeedSettlement(tx, {
      bookingId: spec.id,
      partnerOrgId: spec.partnerOrgId,
      subtotalCents: financials.subtotalCents,
      vatCents: financials.vatCents,
      totalCents: financials.totalCents,
      commissionCents: financials.commissionCents,
      partnerNetCents: financials.partnerNetCents,
      vatRateBps: financials.vatRateBps,
      guestEndUtc,
      now,
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: spec.id,
        fromStatus: "PENDING_PAYMENT",
        toStatus: spec.status,
        actorUserId: spec.customerId,
        reason: "Synthetische demo-reservering aangemaakt door lokale seed.",
      },
    });
  });
}

async function main() {
  if (process.env.NODE_ENV?.toLowerCase() === "production") {
    throw new Error("Refusing to run local dev seed in production.");
  }

  const customer = await upsertUserWithCredential({
    id: "dev_user_customer",
    email: "klant@example.local",
    name: "Synthetic Demo Klant",
    platformRole: "CUSTOMER",
  });

  const partnerOwnerAlpha = await upsertUserWithCredential({
    id: "dev_user_partner_alpha",
    email: "partner-alpha@example.local",
    name: "Synthetic Partner Alpha",
    platformRole: "CUSTOMER",
  });

  const partnerOwnerBeta = await upsertUserWithCredential({
    id: "dev_user_partner_beta",
    email: "partner-beta@example.local",
    name: "Synthetic Partner Beta",
    platformRole: "CUSTOMER",
  });

  const admin = await upsertUserWithCredential({
    id: "dev_user_admin",
    email: "admin@example.local",
    name: "Synthetic Platform Admin",
    platformRole: "SUPER_ADMIN",
    mfaEnabled: true,
  });

  const orgAlpha = await prisma.partnerOrganization.upsert({
    where: { slug: "synthetic-wellness-alpha" },
    update: { status: "ACTIVE" },
    create: {
      id: "dev_org_alpha",
      slug: "synthetic-wellness-alpha",
      legalName: "Synthetic Wellness Alpha B.V.",
      tradeName: "Synthetic Wellness Alpha (Dev)",
      countryCode: "NL",
      status: "ACTIVE",
      payoutSchedule: "BIWEEKLY",
    },
  });

  const orgBeta = await prisma.partnerOrganization.upsert({
    where: { slug: "synthetic-wellness-beta" },
    update: { status: "ACTIVE" },
    create: {
      id: "dev_org_beta",
      slug: "synthetic-wellness-beta",
      legalName: "Synthetic Wellness Beta B.V.",
      tradeName: "Synthetic Wellness Beta (Dev)",
      countryCode: "NL",
      status: "ACTIVE",
      payoutSchedule: "WEEKLY",
    },
  });

  await prisma.partnerMember.upsert({
    where: {
      partnerOrgId_userId: {
        partnerOrgId: orgAlpha.id,
        userId: partnerOwnerAlpha.id,
      },
    },
    update: { role: "OWNER" },
    create: {
      partnerOrgId: orgAlpha.id,
      userId: partnerOwnerAlpha.id,
      role: "OWNER",
    },
  });

  await prisma.partnerMember.upsert({
    where: {
      partnerOrgId_userId: {
        partnerOrgId: orgBeta.id,
        userId: partnerOwnerBeta.id,
      },
    },
    update: { role: "OWNER" },
    create: {
      partnerOrgId: orgBeta.id,
      userId: partnerOwnerBeta.id,
      role: "OWNER",
    },
  });

  const commonFaqs = [
    {
      question: "Is de sauna volledig privé tijdens mijn reservering?",
      answer:
        "Ja. Je boekt altijd een volledige privé suite met eigen toegang, kleedruimte en sanitair. Niemand anders heeft toegang tijdens jouw tijdslot.",
    },
    {
      question: "Zijn handdoeken en badjassen inbegrepen?",
      answer:
        "Standaard liggen schone handdoeken klaar. Extra badjassen of een wellnesspakket kun je optioneel toevoegen tijdens het reserveren.",
    },
    {
      question: "Hoe wordt hygiëne tussen gasten gewaarborgd?",
      answer:
        "Tussen elke reservering wordt automatisch minimaal 30 minuten schoonmaak- en ventilatietijd geblokkeerd in de suite-agenda.",
    },
  ];

  const utrechtBundle = await seedLocationBundle({
    id: "dev_loc_alpha",
    partnerOrgId: orgAlpha.id,
    slug: "synthetic-dev-utrecht",
    name: "EigenSauna Dev Locatie Utrecht (Synthetic)",
    city: "Utrecht",
    province: "Utrecht",
    postcode: "3511 AA",
    addressLine1: "Voorbeeldstraat 1",
    latitude: 52.0907,
    longitude: 5.1214,
    cancellationPolicyType: "MODERATE",
    depositBps: 0,
    featuredRank: 1,
    summary: "Rustige stadsspa in Utrecht met Finse cederhout-sauna, bubbelbad en 30 minuten schoonmaakbuffer.",
    description:
      "Een synthetische demo-locatie in het hart van Utrecht. De suites zijn afgewerkt met natuurlijk ceder- en berkenhout, gedempte verlichting en een ruime rusthoek. Ideaal om ongestoord samen te ontspannen met live beschikbaarheid en heldere all-in tarieven.",
    directions: "Gratis parkeren voor de deur (demo-locatie). 8 minuten lopen vanaf Utrecht Centraal.",
    facilities: ["finse_sauna", "jacuzzi", "stoombad", "romantisch", "luxe"],
    faqs: commonFaqs,
    suites: [
      {
        id: "dev_suite_ceder",
        slug: "suite-ceder",
        name: "Suite Ceder (Dev)",
        description: "Intieme privé suite voor 2 tot 4 gasten met Finse cederhout-sauna, regendouche en verwarmd bubbelbad.",
        facilities: ["finse_sauna", "jacuzzi", "romantisch"],
        minGuests: 1,
        maxGuests: 4,
        includedGuests: 2,
        basePriceCents: 11900,
        extraGuestPriceCents: 2500,
      },
      {
        id: "dev_suite_berk",
        slug: "suite-berk",
        name: "Suite Berk (Dev)",
        description: "Ruime wellness suite voor 2 tot 6 gasten met Finse sauna, Turks stoombad, jacuzzi en lounge.",
        facilities: ["finse_sauna", "jacuzzi", "stoombad", "luxe"],
        minGuests: 1,
        maxGuests: 6,
        includedGuests: 2,
        basePriceCents: 14900,
        extraGuestPriceCents: 3000,
      },
    ],
    extras: [
      {
        id: "dev_extra_utrecht_linens",
        name: "Badjassen- & slipperspakket",
        description: "Zachte katoenen badjas en spa-slippers per gast.",
        priceCents: 950,
        pricingUnit: "PER_GUEST",
        category: "LINENS",
      },
      {
        id: "dev_extra_utrecht_romantic",
        name: "Romantisch arrangement",
        description: "Sfeerverlichting, verse kruidenthee en ambachtelijke chocolade.",
        priceCents: 2450,
        pricingUnit: "PER_BOOKING",
        category: "ROMANTIC",
      },
    ],
  });

  await seedLocationBundle({
    id: "dev_loc_amsterdam",
    partnerOrgId: orgAlpha.id,
    slug: "synthetic-dev-amsterdam",
    name: "EigenSauna Dev Studio Amsterdam (Synthetic)",
    city: "Amsterdam",
    province: "Noord-Holland",
    postcode: "1017 BZ",
    addressLine1: "Grachtenvoorbeeld 42",
    latitude: 52.3676,
    longitude: 4.9041,
    cancellationPolicyType: "FLEXIBLE",
    depositBps: 2500,
    featuredRank: 2,
    summary: "Luxe privé wellness in Amsterdam met verwarmd binnenzwembad, infrarood en 25% aanbetaling.",
    description:
      "Synthetische demo-locatie in Amsterdam met focus op minimalistisch comfort: een verwarmd plunge-zwembad, panoramische infraroodcabine en fluisterstille klimaatregeling. Flexibel annuleren tot 48 uur voor aanvang.",
    directions: "Bereikbaar per tram en metro (demo-locatie). Parkeergarage op 200 meter.",
    facilities: ["zwembad", "infrarood", "finse_sauna", "luxe", "overnachting"],
    faqs: commonFaqs,
    suites: [
      {
        id: "dev_suite_amstel",
        slug: "suite-amstel",
        name: "Suite Amstel (Dev)",
        description: "Privé wellness met verwarmd binnenzwembad (32°C), Finse sauna en infraroodstralers.",
        facilities: ["zwembad", "finse_sauna", "infrarood", "luxe"],
        minGuests: 1,
        maxGuests: 4,
        includedGuests: 2,
        basePriceCents: 15900,
        extraGuestPriceCents: 3000,
      },
    ],
    extras: [
      {
        id: "dev_extra_ams_drinks",
        name: "Wellness thee- & fruitplank",
        description: "Biologische losse thee, gekoeld bronwater en seizoensfruit.",
        priceCents: 1950,
        pricingUnit: "PER_BOOKING",
        category: "FOOD_DRINK",
      },
    ],
  });

  await seedLocationBundle({
    id: "dev_loc_rotterdam",
    partnerOrgId: orgBeta.id,
    slug: "synthetic-dev-rotterdam",
    name: "EigenSauna Dev Haven Rotterdam (Synthetic)",
    city: "Rotterdam",
    province: "Zuid-Holland",
    postcode: "3011 AA",
    addressLine1: "Kadevoorbeeld 18",
    latitude: 51.9244,
    longitude: 4.4777,
    cancellationPolicyType: "MODERATE",
    depositBps: 0,
    featuredRank: 3,
    summary: "Moderne privé sauna met beschutte buitentuin, jacuzzi en Turks stoombad in Rotterdam.",
    description:
      "Synthetische demo-locatie aan de rand van Rotterdam met een afgeschermde privé binnentuin, buiten-jacuzzi en aromatisch stoombad. Volledig contactloos inchecken via persoonlijke toegangscode.",
    directions: "Eigen overdekte parkeerplaatsen beschikbaar (demo-locatie).",
    facilities: ["jacuzzi", "stoombad", "buiten", "finse_sauna", "romantisch"],
    faqs: commonFaqs,
    suites: [
      {
        id: "dev_suite_maas",
        slug: "suite-maas",
        name: "Suite Maas (Dev)",
        description: "Privé spa met beschutte patio, buiten-jacuzzi, stoomcabine en koude stortdouche.",
        facilities: ["jacuzzi", "stoombad", "buiten", "romantisch"],
        minGuests: 1,
        maxGuests: 4,
        includedGuests: 2,
        basePriceCents: 12900,
        extraGuestPriceCents: 2500,
      },
    ],
    extras: [
      {
        id: "dev_extra_rdam_massage",
        name: "Aromatherapie opgietset",
        description: "Drie natuurlijke etherische oliën (eucalyptus, lavendel, dennen) voor eigen opgietmomenten.",
        priceCents: 1250,
        pricingUnit: "PER_BOOKING",
        category: "MASSAGE",
      },
    ],
  });

  await seedLocationBundle({
    id: "dev_loc_eindhoven",
    partnerOrgId: orgBeta.id,
    slug: "synthetic-dev-eindhoven",
    name: "EigenSauna Dev Bosrand Eindhoven (Synthetic)",
    city: "Eindhoven",
    province: "Noord-Brabant",
    postcode: "5611 AB",
    addressLine1: "Bosrandvoorbeeld 7",
    latitude: 51.4416,
    longitude: 5.4697,
    cancellationPolicyType: "STRICT",
    depositBps: 0,
    featuredRank: 4,
    summary: "Betaalbare, sfeervolle privé sauna met infrarood en jacuzzi nabij het groen van Eindhoven.",
    description:
      "Synthetische demo-locatie in Eindhoven gericht op warme eenvoud en scherpe all-in prijzen. Met ruime infraroodcabine, bubbelbad en eigen rustbedden.",
    directions: "Direct aan de ring met ruime gratis parkeergelegenheid (demo-locatie).",
    facilities: ["infrarood", "jacuzzi", "buiten", "overnachting"],
    faqs: commonFaqs,
    suites: [
      {
        id: "dev_suite_heide",
        slug: "suite-heide",
        name: "Suite Heide (Dev)",
        description: "Sfeervolle privé suite met full-spectrum infrarood, bubbelbad en tuinuitzicht.",
        facilities: ["infrarood", "jacuzzi", "buiten"],
        minGuests: 1,
        maxGuests: 2,
        includedGuests: 2,
        basePriceCents: 9900,
        extraGuestPriceCents: 2000,
      },
    ],
    extras: [
      {
        id: "dev_extra_ehv_linens",
        name: "Extra handdoekenset",
        description: "Twee grote saunahanddoeken per persoon.",
        priceCents: 650,
        pricingUnit: "PER_GUEST",
        category: "LINENS",
      },
    ],
  });

  const suiteCeder = utrechtBundle.suitesBySlug.get("suite-ceder");
  const suiteBerk = utrechtBundle.suitesBySlug.get("suite-berk");
  if (!suiteCeder || !suiteBerk) {
    throw new Error("Expected seeded Utrecht suites (suite-ceder, suite-berk) to exist.");
  }

  await seedSampleBooking({
    id: "dev_booking_utrecht_upcoming",
    allocationId: "dev_alloc_utrecht_upcoming",
    paymentId: "dev_pay_utrecht_upcoming",
    bookingNumber: "ES-DEMO-1001",
    suiteId: suiteCeder.id,
    locationId: utrechtBundle.location.id,
    partnerOrgId: orgAlpha.id,
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: customer.email,
    status: "CONFIRMED",
    dayOffsetFromToday: 2,
    startLocalTime: "14:00",
    durationMins: 120,
    cleaningBufferMins: suiteCeder.cleaningBufferMins,
    guestCount: 2,
    baseWithGuestsTotalCents: 11900,
    extrasCents: 1900,
    cancellationPolicyType: "MODERATE",
  });

  await seedSampleBooking({
    id: "dev_booking_berk_upcoming",
    allocationId: "dev_alloc_berk_upcoming",
    paymentId: "dev_pay_berk_upcoming",
    bookingNumber: "ES-DEMO-1002",
    suiteId: suiteBerk.id,
    locationId: utrechtBundle.location.id,
    partnerOrgId: orgAlpha.id,
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: customer.email,
    status: "CONFIRMED",
    dayOffsetFromToday: 3,
    startLocalTime: "18:00",
    durationMins: 180,
    cleaningBufferMins: suiteBerk.cleaningBufferMins,
    guestCount: 3,
    baseWithGuestsTotalCents: 22400,
    extrasCents: 2450,
    cancellationPolicyType: "MODERATE",
  });

  await seedSampleBooking({
    id: "dev_booking_utrecht_completed",
    allocationId: "dev_alloc_utrecht_completed",
    paymentId: "dev_pay_utrecht_completed",
    bookingNumber: "ES-DEMO-1003",
    suiteId: suiteCeder.id,
    locationId: utrechtBundle.location.id,
    partnerOrgId: orgAlpha.id,
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: customer.email,
    status: "COMPLETED",
    dayOffsetFromToday: -5,
    startLocalTime: "13:00",
    durationMins: 120,
    cleaningBufferMins: suiteCeder.cleaningBufferMins,
    guestCount: 2,
    baseWithGuestsTotalCents: 11900,
    extrasCents: 0,
    cancellationPolicyType: "MODERATE",
  });

  await prisma.auditLog.create({
    data: {
      actorUserId: admin.id,
      actorRole: admin.platformRole,
      action: "FOUNDATION_SEED_COMPLETED",
      targetType: "SYSTEM",
      metadataJson: {
        seededUsers: [customer.email, partnerOwnerAlpha.email, partnerOwnerBeta.email, admin.email],
        seededLocations: [
          "synthetic-dev-utrecht",
          "synthetic-dev-amsterdam",
          "synthetic-dev-rotterdam",
          "synthetic-dev-eindhoven",
        ],
        seededBookings: ["ES-DEMO-1001", "ES-DEMO-1002", "ES-DEMO-1003"],
      },
    },
  });

  console.log("Synthetic local dev seed completed (4 Dutch cities, 5 suites, 3 sample bookings).");
  console.log("Demo accounts (password: LocalDevPassword123!):");
  console.log("  Customer:      klant@example.local");
  console.log("  Partner Alpha: partner-alpha@example.local");
  console.log("  Partner Beta:  partner-beta@example.local");
  console.log("  Admin:         admin@example.local");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
