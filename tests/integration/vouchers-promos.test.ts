import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@privesauna/db";
import { computePromoDiscountCents, generateReferralCode, generateVoucherCode } from "../../apps/web/src/lib/seo";

const tag = `P9_${Date.now()}`;
const promoCode = `WELKOM_${tag}`.toUpperCase();
const voucherCode = generateVoucherCode();
const referralCodeStr = generateReferralCode("Sanne");
const subscriberEmail = `nieuwsbrief-${tag.toLowerCase()}@eigensauna.local`;

afterAll(async () => {
  await prisma.promoCode.deleteMany({ where: { code: promoCode } });
  await prisma.giftVoucher.deleteMany({ where: { code: voucherCode } });
  await prisma.referralCode.deleteMany({ where: { code: referralCodeStr } });
  await prisma.newsletterSubscriber.deleteMany({ where: { email: subscriberEmail } });
});

describe("Phase 9: Promo Codes, Gift Vouchers & Newsletter persistence", () => {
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
});
