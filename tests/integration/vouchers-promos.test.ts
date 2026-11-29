import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelBooking,
  closeBookingEngineRedis,
  confirmBooking,
  createBookingFromHold,
  createBookingHold,
  expirePendingBooking,
  validateDiscountCode,
} from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import {
  computePromoDiscountCents,
  generateReferralCode,
  generateVoucherCode,
} from "../../apps/web/src/lib/seo";

const tag = `P9_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const promoCode = `WELKOM_${tag}`.toUpperCase();
const partnerPromoCode = `PARTNER_${tag}`.toUpperCase();
const singleUsePromoCode = `ONCE_${tag}`.toUpperCase();
const partialRefundPromoCode = `PARTIAL_${tag}`.toUpperCase();
const voucherCode = generateVoucherCode();
const expiredVoucherCode = generateVoucherCode();
const partialVoucherCode = generateVoucherCode();
const fullVoucherCode = generateVoucherCode();
const raceVoucherCode = generateVoucherCode();
const lateSpentVoucherCode = generateVoucherCode();
const lateRecoverableVoucherCode = generateVoucherCode();
const referralCodeStr = generateReferralCode("Sanne");
const checkoutReferralCodeStr = generateReferralCode("Mila");
const partialReferralCodeStr = generateReferralCode("Lotte");
const subscriberEmail = `nieuwsbrief-${tag.toLowerCase()}@eigensauna.local`;

const ids = {
  orgAlpha: `vp_org_a_${tag}`,
  orgBeta: `vp_org_b_${tag}`,
  location: `vp_loc_${tag}`,
  suite: `vp_suite_${tag}`,
  suite2: `vp_suite2_${tag}`,
};

function futureSlot(daysAhead: number, startHourUtc: number, durationHours = 2) {
  const start = new Date(Date.now() + daysAhead * 86_400_000);
  start.setUTCHours(startHourUtc, 0, 0, 0);
  const end = new Date(start.getTime() + durationHours * 3_600_000);
  return { start, end };
}

beforeAll(async () => {
  await prisma.partnerOrganization.createMany({
    data: [
      {
        id: ids.orgAlpha,
        slug: `vp-org-a-${tag.toLowerCase()}`,
        legalName: `Alpha Wellness BV ${tag}`,
        tradeName: `Alpha Wellness ${tag}`,
        status: "ACTIVE",
      },
      {
        id: ids.orgBeta,
        slug: `vp-org-b-${tag.toLowerCase()}`,
        legalName: `Beta Wellness BV ${tag}`,
        tradeName: `Beta Wellness ${tag}`,
        status: "ACTIVE",
      },
    ],
  });

  await prisma.location.create({
    data: {
      id: ids.location,
      partnerOrgId: ids.orgAlpha,
      slug: `vp-loc-${tag.toLowerCase()}`,
      name: `Voucher Test Spa ${tag}`,
      description: "Testlocatie voor vouchers, promos en referrals",
      addressLine1: "Testlaan 1",
      postcode: "3511AA",
      city: "Utrecht",
      province: "Utrecht",
      cancellationPolicyType: "MODERATE",
      status: "ACTIVE",
    },
  });

  await prisma.suite.createMany({
    data: [
      {
        id: ids.suite,
        locationId: ids.location,
        slug: `vp-suite-${tag.toLowerCase()}`,
        name: "Voucher Suite 1",
        minGuests: 1,
        maxGuests: 6,
        includedGuests: 2,
        basePriceCents: 10000,
        extraGuestPriceCents: 2000,
        minDurationMins: 120,
        maxDurationMins: 240,
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 365,
        status: "ACTIVE",
      },
      {
        id: ids.suite2,
        locationId: ids.location,
        slug: `vp-suite2-${tag.toLowerCase()}`,
        name: "Voucher Suite 2",
        minGuests: 1,
        maxGuests: 6,
        includedGuests: 2,
        basePriceCents: 10000,
        extraGuestPriceCents: 2000,
        minDurationMins: 120,
        maxDurationMins: 240,
        slotGranularityMins: 30,
        prepBufferMins: 0,
        cleaningBufferMins: 30,
        allowCleaningAfterClose: true,
        minLeadTimeMins: 60,
        maxAdvanceDays: 365,
        status: "ACTIVE",
      },
    ],
  });

  await prisma.suiteDurationOption.createMany({
    data: [ids.suite, ids.suite2].map((suiteId) => ({
      suiteId,
      durationMins: 120,
      priceCents: 10000,
      includedGuests: 2,
      extraGuestPriceCents: 2000,
      isActive: true,
    })),
  });

  await prisma.suiteWeeklySchedule.createMany({
    data: [ids.suite, ids.suite2].flatMap((suiteId) =>
      [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        suiteId,
        dayOfWeek,
        isClosed: false,
        openLocalTime: "08:00",
        closeLocalTime: "23:00",
      })),
    ),
  });
});

afterAll(async () => {
  await prisma.booking.deleteMany({ where: { locationId: ids.location } });
  await prisma.bookingHold.deleteMany({ where: { suiteId: { in: [ids.suite, ids.suite2] } } });
  await prisma.resourceAllocation.deleteMany({
    where: { suiteId: { in: [ids.suite, ids.suite2] } },
  });
  await prisma.suiteDailyAvailability.deleteMany({
    where: { suiteId: { in: [ids.suite, ids.suite2] } },
  });
  await prisma.suite.deleteMany({ where: { id: { in: [ids.suite, ids.suite2] } } });
  await prisma.location.deleteMany({ where: { id: ids.location } });
  await prisma.partnerOrganization.deleteMany({
    where: { id: { in: [ids.orgAlpha, ids.orgBeta] } },
  });
  await prisma.promoCode.deleteMany({
    where: {
      code: {
        in: [promoCode, partnerPromoCode, singleUsePromoCode, partialRefundPromoCode],
      },
    },
  });
  await prisma.giftVoucher.deleteMany({
    where: {
      code: {
        in: [
          voucherCode,
          expiredVoucherCode,
          partialVoucherCode,
          fullVoucherCode,
          raceVoucherCode,
          lateSpentVoucherCode,
          lateRecoverableVoucherCode,
        ],
      },
    },
  });
  await prisma.referralCode.deleteMany({
    where: {
      code: {
        in: [referralCodeStr, checkoutReferralCodeStr, partialReferralCodeStr],
      },
    },
  });
  await prisma.newsletterSubscriber.deleteMany({ where: { email: subscriberEmail } });
  await closeBookingEngineRedis();
});

describe("Phase 9: Promo Codes, Gift Vouchers, Referrals & Atomic Checkout Redemptions", () => {
  it("creates & validates a promo code and gift voucher against PostgreSQL", async () => {
    const promo = await prisma.promoCode.create({
      data: {
        code: promoCode,
        description: "10% welkomstkorting",
        discountType: "PERCENT_BPS",
        value: 1000,
        minSubtotalCents: 5000,
      },
    });
    const calc = computePromoDiscountCents({
      subtotalCents: 18000,
      discountType: promo.discountType,
      value: promo.value,
      minSubtotalCents: promo.minSubtotalCents,
    });
    expect(calc.discountCents).toBe(1800);
    expect(calc.finalCents).toBe(16200);

    const expiresAt = new Date(Date.now() + 730 * 86_400_000);
    const voucher = await prisma.giftVoucher.create({
      data: {
        code: voucherCode,
        initialAmountCents: 10000,
        remainingAmountCents: 10000,
        purchaserName: "Lotte",
        purchaserEmail: "lotte@eigensauna.local",
        recipientName: "Daan",
        expiresAt,
      },
    });
    expect(voucher.status).toBe("ACTIVE");
    expect(voucher.remainingAmountCents).toBe(10000);
  });

  it("enforces partnerOrgId scoping even when caller omits partnerOrgId, and rejects expired vouchers", async () => {
    await prisma.promoCode.create({
      data: {
        code: partnerPromoCode,
        description: "Alleen voor Alpha",
        discountType: "FIXED_CENTS",
        value: 2000,
        partnerOrgId: ids.orgAlpha,
      },
    });

    // Omitting partnerOrgId must NOT bypass partner scoping.
    await expect(
      validateDiscountCode({
        code: partnerPromoCode,
        subtotalCents: 10000,
      }),
    ).rejects.toThrow(ApiError);

    // Wrong partnerOrgId must fail.
    await expect(
      validateDiscountCode({
        code: partnerPromoCode,
        subtotalCents: 10000,
        partnerOrgId: ids.orgBeta,
      }),
    ).rejects.toThrow(ApiError);

    // Matching partnerOrgId succeeds.
    const valid = await validateDiscountCode({
      code: partnerPromoCode,
      subtotalCents: 10000,
      partnerOrgId: ids.orgAlpha,
    });
    expect(valid.kind).toBe("PROMO");
    expect(valid.discountCents).toBe(2000);

    // Expired voucher with ACTIVE row status must be rejected as expired.
    await prisma.giftVoucher.create({
      data: {
        code: expiredVoucherCode,
        initialAmountCents: 5000,
        remainingAmountCents: 5000,
        purchaserName: "Eva",
        purchaserEmail: "eva@eigensauna.local",
        recipientName: "Tom",
        status: "ACTIVE",
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    await expect(
      validateDiscountCode({
        code: expiredVoucherCode,
        subtotalCents: 10000,
      }),
    ).rejects.toThrow(/verlopen/i);
  });

  it("atomically redeems single-use promo codes and restores redemptionCount on booking expiry", async () => {
    await prisma.promoCode.create({
      data: {
        code: singleUsePromoCode,
        description: "Eenmalige €25 korting",
        discountType: "FIXED_CENTS",
        value: 2500,
        maxRedemptions: 1,
      },
    });

    const slot1 = futureSlot(5, 10);
    const hold1 = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slot1.start,
      guestEndUtc: slot1.end,
      guestCount: 2,
      idempotencyKey: `hold_p1_${tag}`,
      sessionToken: `sess_p1_${tag}`,
    });

    const created1 = await createBookingFromHold({
      holdId: hold1.holdId,
      idempotencyKey: `idem_p1_${tag}`,
      sessionToken: `sess_p1_${tag}`,
      customerName: "Anouk Bakker",
      customerEmail: `anouk-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: singleUsePromoCode,
    });

    expect(created1.booking.discountCents).toBe(2500);
    expect(created1.booking.totalCents).toBe(7500);
    expect(created1.booking.appliedDiscount?.code).toBe(singleUsePromoCode);

    // Second booking must fail because maxRedemptions=1 is exhausted.
    const slot2 = futureSlot(5, 14);
    const hold2 = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slot2.start,
      guestEndUtc: slot2.end,
      guestCount: 2,
      idempotencyKey: `hold_p2_${tag}`,
      sessionToken: `sess_p2_${tag}`,
    });

    await expect(
      createBookingFromHold({
        holdId: hold2.holdId,
        idempotencyKey: `idem_p2_${tag}`,
        sessionToken: `sess_p2_${tag}`,
        customerName: "Bram de Vries",
        customerEmail: `bram-${tag.toLowerCase()}@eigensauna.local`,
        discountCode: singleUsePromoCode,
      }),
    ).rejects.toThrow(ApiError);

    // Expiring booking 1 restores the promo redemption count.
    await expirePendingBooking({ bookingId: created1.booking.id });

    const promoAfterExpiry = await prisma.promoCode.findUniqueOrThrow({
      where: { code: singleUsePromoCode },
    });
    expect(promoAfterExpiry.redemptionCount).toBe(0);

    // Now hold 2 can successfully redeem the promo code.
    const created2 = await createBookingFromHold({
      holdId: hold2.holdId,
      idempotencyKey: `idem_p2_retry_${tag}`,
      sessionToken: `sess_p2_${tag}`,
      customerName: "Bram de Vries",
      customerEmail: `bram-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: singleUsePromoCode,
    });
    expect(created2.booking.discountCents).toBe(2500);
    expect(created2.booking.totalCents).toBe(7500);
  });

  it("handles 100%-voucher immediate confirmation, partial voucher cancellation restoration, and concurrent double-spend protection", async () => {
    const expiresAt = new Date(Date.now() + 730 * 86_400_000);

    // 1. 100% voucher coverage -> immediate CONFIRMED booking with €0 total
    await prisma.giftVoucher.create({
      data: {
        code: fullVoucherCode,
        initialAmountCents: 15000,
        remainingAmountCents: 15000,
        purchaserName: "Iris",
        purchaserEmail: "iris@eigensauna.local",
        recipientName: "Niels",
        expiresAt,
      },
    });

    const slotFull = futureSlot(7, 10);
    const holdFull = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotFull.start,
      guestEndUtc: slotFull.end,
      guestCount: 2,
      idempotencyKey: `hold_full_${tag}`,
      sessionToken: `sess_full_${tag}`,
    });

    const fullBooking = await createBookingFromHold({
      holdId: holdFull.holdId,
      idempotencyKey: `idem_full_${tag}`,
      sessionToken: `sess_full_${tag}`,
      customerName: "Niels Visser",
      customerEmail: `niels-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: fullVoucherCode,
    });

    expect(fullBooking.booking.status).toBe("CONFIRMED");
    expect(fullBooking.booking.discountCents).toBe(10000);
    expect(fullBooking.booking.totalCents).toBe(0);

    const voucherAfterFull = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: fullVoucherCode },
    });
    expect(voucherAfterFull.remainingAmountCents).toBe(5000);
    expect(voucherAfterFull.status).toBe("ACTIVE");

    // Full free cancellation (>48h before start under MODERATE policy) restores 100% of voucher amount.
    await cancelBooking({
      bookingId: fullBooking.booking.id,
      cancelledBy: "CUSTOMER",
    });

    const voucherAfterCancel = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: fullVoucherCode },
    });
    expect(voucherAfterCancel.remainingAmountCents).toBe(15000);
    expect(voucherAfterCancel.status).toBe("ACTIVE");

    // 2. Partial voucher + partial (50%) refund tier cancellation restores 50% of voucher discount
    await prisma.giftVoucher.create({
      data: {
        code: partialVoucherCode,
        initialAmountCents: 10000,
        remainingAmountCents: 10000,
        purchaserName: "Iris",
        purchaserEmail: "iris@eigensauna.local",
        recipientName: "Koen",
        expiresAt,
      },
    });

    const slotPartial = futureSlot(8, 10);
    const holdPartial = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotPartial.start,
      guestEndUtc: slotPartial.end,
      guestCount: 2,
      idempotencyKey: `hold_part_${tag}`,
      sessionToken: `sess_part_${tag}`,
    });

    const partialBooking = await createBookingFromHold({
      holdId: holdPartial.holdId,
      idempotencyKey: `idem_part_${tag}`,
      sessionToken: `sess_part_${tag}`,
      customerName: "Koen Smit",
      customerEmail: `koen-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: partialVoucherCode,
    });
    expect(partialBooking.booking.status).toBe("CONFIRMED");

    const voucherDepleted = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: partialVoucherCode },
    });
    expect(voucherDepleted.status).toBe("REDEEMED");
    expect(voucherDepleted.remainingAmountCents).toBe(0);

    // Cancel 30h before start -> MODERATE policy grants 50% refund -> restores €50.00.
    const cancelNow = new Date(slotPartial.start.getTime() - 30 * 3_600_000);
    const cancelResult = await cancelBooking({
      bookingId: partialBooking.booking.id,
      cancelledBy: "CUSTOMER",
      now: cancelNow,
    });
    expect(cancelResult.refundDecision.refundPercent).toBe(50);

    const voucherAfterPartialCancel = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: partialVoucherCode },
    });
    expect(voucherAfterPartialCancel.remainingAmountCents).toBe(5000);
    expect(voucherAfterPartialCancel.status).toBe("ACTIVE");

    const partialRedemption = await prisma.bookingDiscountRedemption.findUniqueOrThrow({
      where: { bookingId: partialBooking.booking.id },
    });
    expect(partialRedemption.status).toBe("PARTIALLY_REVERSED");
    expect(partialRedemption.restoredCents).toBe(5000);

    // 3. Concurrent double-spend race on a €60 voucher -> only 1 succeeds
    await prisma.giftVoucher.create({
      data: {
        code: raceVoucherCode,
        initialAmountCents: 6000,
        remainingAmountCents: 6000,
        purchaserName: "Race",
        purchaserEmail: "race@eigensauna.local",
        recipientName: "Tester",
        expiresAt,
      },
    });

    const slotR1 = futureSlot(10, 10);
    const slotR2 = futureSlot(10, 10);
    const [holdR1, holdR2] = await Promise.all([
      createBookingHold({
        suiteId: ids.suite,
        guestStartUtc: slotR1.start,
        guestEndUtc: slotR1.end,
        guestCount: 2,
        idempotencyKey: `hold_r1_${tag}`,
        sessionToken: `sess_r1_${tag}`,
      }),
      createBookingHold({
        suiteId: ids.suite2,
        guestStartUtc: slotR2.start,
        guestEndUtc: slotR2.end,
        guestCount: 2,
        idempotencyKey: `hold_r2_${tag}`,
        sessionToken: `sess_r2_${tag}`,
      }),
    ]);

    const raceResults = await Promise.allSettled([
      createBookingFromHold({
        holdId: holdR1.holdId,
        idempotencyKey: `idem_r1_${tag}`,
        sessionToken: `sess_r1_${tag}`,
        customerName: "Race Een",
        customerEmail: `r1-${tag.toLowerCase()}@eigensauna.local`,
        discountCode: raceVoucherCode,
      }),
      createBookingFromHold({
        holdId: holdR2.holdId,
        idempotencyKey: `idem_r2_${tag}`,
        sessionToken: `sess_r2_${tag}`,
        customerName: "Race Twee",
        customerEmail: `r2-${tag.toLowerCase()}@eigensauna.local`,
        discountCode: raceVoucherCode,
      }),
    ]);

    const fulfilled = raceResults.filter((r) => r.status === "fulfilled");
    const rejected = raceResults.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const raceVoucherFinal = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: raceVoucherCode },
    });
    expect(raceVoucherFinal.remainingAmountCents).toBe(0);
    expect(raceVoucherFinal.status).toBe("REDEEMED");
  });

  it("blocks self-referral and repeat referral use, and qualifies attribution upon booking confirmation", async () => {
    const ownerEmail = `mila-${tag.toLowerCase()}@eigensauna.local`;
    const friendEmail = `friend-${tag.toLowerCase()}@eigensauna.local`;

    const referral = await prisma.referralCode.create({
      data: {
        code: checkoutReferralCodeStr,
        ownerName: "Mila",
        ownerEmail,
        rewardCents: 1500,
        friendRewardCents: 1500,
      },
    });

    // Self-referral must fail validation.
    await expect(
      validateDiscountCode({
        code: checkoutReferralCodeStr,
        subtotalCents: 10000,
        customerEmail: ownerEmail,
      }),
    ).rejects.toThrow(/eigen vriendencode/i);

    const slot1 = futureSlot(12, 10);
    const hold1 = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slot1.start,
      guestEndUtc: slot1.end,
      guestCount: 2,
      idempotencyKey: `hold_ref1_${tag}`,
      sessionToken: `sess_ref1_${tag}`,
    });

    const created = await createBookingFromHold({
      holdId: hold1.holdId,
      idempotencyKey: `idem_ref1_${tag}`,
      sessionToken: `sess_ref1_${tag}`,
      customerName: "Daan Vriend",
      customerEmail: friendEmail,
      discountCode: checkoutReferralCodeStr,
    });

    expect(created.booking.discountCents).toBe(1500);
    expect(created.booking.totalCents).toBe(8500);

    const attrPending = await prisma.referralAttribution.findUniqueOrThrow({
      where: {
        referralCodeId_referredEmail: {
          referralCodeId: referral.id,
          referredEmail: friendEmail,
        },
      },
    });
    expect(attrPending.bookingId).toBe(created.booking.id);
    expect(attrPending.status).toBe("PENDING");

    // Confirming the booking qualifies the referral attribution.
    await confirmBooking({ bookingId: created.booking.id });

    const attrQualified = await prisma.referralAttribution.findUniqueOrThrow({
      where: { id: attrPending.id },
    });
    expect(attrQualified.status).toBe("QUALIFIED");
    expect(attrQualified.qualifiedAt).not.toBeNull();

    // Repeat use by the same friend must be rejected.
    await expect(
      validateDiscountCode({
        code: checkoutReferralCodeStr,
        subtotalCents: 10000,
        customerEmail: friendEmail,
      }),
    ).rejects.toThrow(ApiError);
  });

  it("upserts newsletter subscribers idempotently without duplicate rows", async () => {
    const first = await prisma.newsletterSubscriber.upsert({
      where: { email: subscriberEmail },
      update: { locale: "nl", unsubscribedAt: null },
      create: { email: subscriberEmail, locale: "nl", source: "test" },
    });
    const second = await prisma.newsletterSubscriber.upsert({
      where: { email: subscriberEmail },
      update: { locale: "en", unsubscribedAt: null },
      create: { email: subscriberEmail, locale: "en", source: "test" },
    });
    expect(second.id).toBe(first.id);
    expect(second.locale).toBe("en");
  });

  it("creates referral codes and idempotently tracks friend attributions", async () => {
    const referral = await prisma.referralCode.create({
      data: {
        code: referralCodeStr,
        ownerName: "Sanne",
        ownerEmail: `sanne-${tag.toLowerCase()}@eigensauna.local`,
      },
    });
    expect(referral.rewardCents).toBe(1500);
    expect(referral.friendRewardCents).toBe(1500);

    const friendEmail = `vriend-${tag.toLowerCase()}@eigensauna.local`;
    const attr1 = await prisma.referralAttribution.upsert({
      where: {
        referralCodeId_referredEmail: {
          referralCodeId: referral.id,
          referredEmail: friendEmail,
        },
      },
      update: {},
      create: {
        referralCodeId: referral.id,
        referredEmail: friendEmail,
        referredName: "Bram",
      },
    });
    const attr2 = await prisma.referralAttribution.upsert({
      where: {
        referralCodeId_referredEmail: {
          referralCodeId: referral.id,
          referredEmail: friendEmail,
        },
      },
      update: { referredName: "Bram Jansen" },
      create: {
        referralCodeId: referral.id,
        referredEmail: friendEmail,
        referredName: "Bram Jansen",
      },
    });
    expect(attr2.id).toBe(attr1.id);
    expect(attr2.status).toBe("PENDING");
  });

  it("blocks late-payment voucher double-spend via savepoint rollback and makes valid late re-debit reversible", async () => {
    const expiresAt = new Date(Date.now() + 730 * 86_400_000);

    // Scenario A: Voucher restored on hold expiry, then spent by Booking 2 -> late payment on Booking 1 MUST NOT confirm
    await prisma.giftVoucher.create({
      data: {
        code: lateSpentVoucherCode,
        initialAmountCents: 6000,
        remainingAmountCents: 6000,
        purchaserName: "Late",
        purchaserEmail: "late@eigensauna.local",
        recipientName: "Guest",
        expiresAt,
      },
    });

    const slotA1 = futureSlot(15, 10);
    const holdA1 = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotA1.start,
      guestEndUtc: slotA1.end,
      guestCount: 2,
      idempotencyKey: `hold_late_a1_${tag}`,
      sessionToken: `sess_late_a1_${tag}`,
    });
    const bookingA1 = await createBookingFromHold({
      holdId: holdA1.holdId,
      idempotencyKey: `idem_late_a1_${tag}`,
      sessionToken: `sess_late_a1_${tag}`,
      customerName: "Late Een",
      customerEmail: `late-a1-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: lateSpentVoucherCode,
    });
    expect(bookingA1.booking.status).toBe("PENDING_PAYMENT");
    expect(bookingA1.booking.discountCents).toBe(6000);

    // Expire booking A1 -> voucher is restored to €60, redemption becomes REVERSED
    await expirePendingBooking({ bookingId: bookingA1.booking.id });

    // Booking A2 legitimately spends the restored €60 voucher
    const slotA2 = futureSlot(16, 10);
    const holdA2 = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotA2.start,
      guestEndUtc: slotA2.end,
      guestCount: 2,
      idempotencyKey: `hold_late_a2_${tag}`,
      sessionToken: `sess_late_a2_${tag}`,
    });
    const bookingA2 = await createBookingFromHold({
      holdId: holdA2.holdId,
      idempotencyKey: `idem_late_a2_${tag}`,
      sessionToken: `sess_late_a2_${tag}`,
      customerName: "Late Twee",
      customerEmail: `late-a2-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: lateSpentVoucherCode,
    });
    await confirmBooking({ bookingId: bookingA2.booking.id });

    // Late payment webhook arrives for Booking A1 -> re-debit fails -> savepoint rolls back slot reacquire -> CONFLICT_REQUIRES_REFUND
    const lateConfirmA1 = await confirmBooking({ bookingId: bookingA1.booking.id });
    expect(lateConfirmA1.outcome).toBe("CONFLICT_REQUIRES_REFUND");
    expect(lateConfirmA1.booking.status).toBe("EXPIRED");

    const activeAllocA1 = await prisma.resourceAllocation.findFirst({
      where: { bookingId: bookingA1.booking.id, status: "ACTIVE" },
    });
    expect(activeAllocA1).toBeNull();

    const conflictA1 = await prisma.bookingConflict.findFirst({
      where: { bookingId: bookingA1.booking.id, status: "OPEN" },
    });
    expect(conflictA1).not.toBeNull();

    const voucherA = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: lateSpentVoucherCode },
    });
    expect(voucherA.remainingAmountCents).toBe(0);
    expect(voucherA.status).toBe("REDEEMED");

    // Scenario B: Voucher still available -> late payment atomically re-debits, transitions redemption to QUALIFIED, and subsequent free cancel restores it again
    await prisma.giftVoucher.create({
      data: {
        code: lateRecoverableVoucherCode,
        initialAmountCents: 6000,
        remainingAmountCents: 6000,
        purchaserName: "Recover",
        purchaserEmail: "recover@eigensauna.local",
        recipientName: "Guest",
        expiresAt,
      },
    });

    const slotB1 = futureSlot(17, 10);
    const holdB1 = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotB1.start,
      guestEndUtc: slotB1.end,
      guestCount: 2,
      idempotencyKey: `hold_late_b1_${tag}`,
      sessionToken: `sess_late_b1_${tag}`,
    });
    const bookingB1 = await createBookingFromHold({
      holdId: holdB1.holdId,
      idempotencyKey: `idem_late_b1_${tag}`,
      sessionToken: `sess_late_b1_${tag}`,
      customerName: "Recover Een",
      customerEmail: `late-b1-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: lateRecoverableVoucherCode,
    });
    await expirePendingBooking({ bookingId: bookingB1.booking.id });

    const lateConfirmB1 = await confirmBooking({ bookingId: bookingB1.booking.id });
    expect(lateConfirmB1.outcome).toBe("CONFIRMED_LATE_REACQUIRED");
    expect(lateConfirmB1.booking.status).toBe("CONFIRMED");

    const voucherBRedebited = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: lateRecoverableVoucherCode },
    });
    expect(voucherBRedebited.remainingAmountCents).toBe(0);
    expect(voucherBRedebited.status).toBe("REDEEMED");

    const redemptionBQualified = await prisma.bookingDiscountRedemption.findUniqueOrThrow({
      where: { bookingId: bookingB1.booking.id },
    });
    expect(redemptionBQualified.status).toBe("QUALIFIED");
    expect(redemptionBQualified.reversedAt).toBeNull();
    expect(redemptionBQualified.restoredCents).toBe(0);

    // Free cancellation restores the re-debited voucher cleanly
    await cancelBooking({
      bookingId: bookingB1.booking.id,
      cancelledBy: "CUSTOMER",
    });

    const voucherBRestored = await prisma.giftVoucher.findUniqueOrThrow({
      where: { code: lateRecoverableVoucherCode },
    });
    expect(voucherBRestored.remainingAmountCents).toBe(6000);
    expect(voucherBRestored.status).toBe("ACTIVE");
  });

  it("keeps PROMO and REFERRAL redemption status QUALIFIED on 50% partial-refund cancellations", async () => {
    await prisma.promoCode.create({
      data: {
        code: partialRefundPromoCode,
        description: "€20 korting (partial refund test)",
        discountType: "FIXED_CENTS",
        value: 2000,
        maxRedemptions: 5,
        isActive: true,
      },
    });

    const slotP = futureSlot(18, 10);
    const holdP = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotP.start,
      guestEndUtc: slotP.end,
      guestCount: 2,
      idempotencyKey: `hold_partial_promo_${tag}`,
      sessionToken: `sess_partial_promo_${tag}`,
    });
    const promoBooking = await createBookingFromHold({
      holdId: holdP.holdId,
      idempotencyKey: `idem_partial_promo_${tag}`,
      sessionToken: `sess_partial_promo_${tag}`,
      customerName: "Partial Promo",
      customerEmail: `partial-promo-${tag.toLowerCase()}@eigensauna.local`,
      discountCode: partialRefundPromoCode,
    });
    await confirmBooking({ bookingId: promoBooking.booking.id });

    // Cancel 30h before start -> 50% refund tier under MODERATE policy
    const promoCancelNow = new Date(slotP.start.getTime() - 30 * 3_600_000);
    const promoCancel = await cancelBooking({
      bookingId: promoBooking.booking.id,
      cancelledBy: "CUSTOMER",
      now: promoCancelNow,
    });
    expect(promoCancel.refundDecision.refundPercent).toBe(50);

    const promoAfter = await prisma.promoCode.findUniqueOrThrow({
      where: { code: partialRefundPromoCode },
    });
    expect(promoAfter.redemptionCount).toBe(1);

    const promoRedemptionAfter = await prisma.bookingDiscountRedemption.findUniqueOrThrow({
      where: { bookingId: promoBooking.booking.id },
    });
    expect(promoRedemptionAfter.status).toBe("QUALIFIED");
    expect(promoRedemptionAfter.reversedAt).toBeNull();
    expect(promoRedemptionAfter.restoredCents).toBe(0);

    // Referral partial refund cancellation
    const ownerEmail = `lotte-${tag.toLowerCase()}@eigensauna.local`;
    const friendEmail = `lotte-friend-${tag.toLowerCase()}@eigensauna.local`;
    const referral = await prisma.referralCode.create({
      data: {
        code: partialReferralCodeStr,
        ownerName: "Lotte",
        ownerEmail,
        rewardCents: 1500,
        friendRewardCents: 1500,
      },
    });

    const slotR = futureSlot(19, 10);
    const holdR = await createBookingHold({
      suiteId: ids.suite,
      guestStartUtc: slotR.start,
      guestEndUtc: slotR.end,
      guestCount: 2,
      idempotencyKey: `hold_partial_ref_${tag}`,
      sessionToken: `sess_partial_ref_${tag}`,
    });
    const refBooking = await createBookingFromHold({
      holdId: holdR.holdId,
      idempotencyKey: `idem_partial_ref_${tag}`,
      sessionToken: `sess_partial_ref_${tag}`,
      customerName: "Lotte Vriend",
      customerEmail: friendEmail,
      discountCode: partialReferralCodeStr,
    });
    await confirmBooking({ bookingId: refBooking.booking.id });

    const refCancelNow = new Date(slotR.start.getTime() - 30 * 3_600_000);
    const refCancel = await cancelBooking({
      bookingId: refBooking.booking.id,
      cancelledBy: "CUSTOMER",
      now: refCancelNow,
    });
    expect(refCancel.refundDecision.refundPercent).toBe(50);

    const attrAfter = await prisma.referralAttribution.findUniqueOrThrow({
      where: {
        referralCodeId_referredEmail: {
          referralCodeId: referral.id,
          referredEmail: friendEmail,
        },
      },
    });
    expect(attrAfter.status).toBe("QUALIFIED");

    const refRedemptionAfter = await prisma.bookingDiscountRedemption.findUniqueOrThrow({
      where: { bookingId: refBooking.booking.id },
    });
    expect(refRedemptionAfter.status).toBe("QUALIFIED");
    expect(refRedemptionAfter.reversedAt).toBeNull();
    expect(refRedemptionAfter.restoredCents).toBe(0);
  });
});
