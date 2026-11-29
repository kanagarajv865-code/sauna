import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";
import { computePromoDiscountCents } from "@/lib/seo";

export const dynamic = "force-dynamic";

const validateSchema = z.object({
  code: z.string().trim().min(3).max(60),
  subtotalCents: z.number().int().min(100),
  partnerOrgId: z.string().optional(),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "promos-validate-min",
        limit: 15,
        windowMs: 60_000,
      },
      {
        request,
        scope: "promos-validate-hour",
        limit: 60,
        windowMs: 60 * 60_000,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = validateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Voer een geldige kortings- of cadeauboncode in.");
    }

    const code = parsed.data.code.toUpperCase();
    const now = new Date();

    // 1. Check PromoCode
    const promo = await prisma.promoCode.findUnique({ where: { code } });
    if (promo) {
      if (!promo.isActive) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is niet meer actief.");
      }
      if (promo.validFrom > now || (promo.validTo && promo.validTo < now)) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is verlopen of nog niet geldig.");
      }
      if (promo.maxRedemptions !== null && promo.redemptionCount >= promo.maxRedemptions) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is volledig verbruikt.");
      }
      if (promo.partnerOrgId && parsed.data.partnerOrgId && promo.partnerOrgId !== parsed.data.partnerOrgId) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze kortingscode is niet geldig voor deze locatie.");
      }

      const calc = computePromoDiscountCents({
        subtotalCents: parsed.data.subtotalCents,
        discountType: promo.discountType,
        value: promo.value,
        minSubtotalCents: promo.minSubtotalCents,
      });
      if (!calc.eligible) {
        throw new ApiError(400, "VALIDATION_ERROR", calc.reason ?? "Bestelbedrag te laag voor kortingscode.");
      }

      return {
        kind: "PROMO" as const,
        code: promo.code,
        description: promo.description,
        discountCents: calc.discountCents,
        finalCents: calc.finalCents,
      };
    }

    // 2. Check GiftVoucher
    const voucher = await prisma.giftVoucher.findUnique({ where: { code } });
    if (voucher) {
      if (voucher.status !== "ACTIVE" || voucher.remainingAmountCents <= 0) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze cadeaubon heeft geen openstaand saldo meer.");
      }
      if (voucher.expiresAt < now) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze cadeaubon is verlopen.");
      }
      const discountCents = Math.min(parsed.data.subtotalCents, voucher.remainingAmountCents);
      return {
        kind: "VOUCHER" as const,
        code: voucher.code,
        description: `EigenSauna Cadeaubon (saldo €${(voucher.remainingAmountCents / 100).toFixed(2)})`,
        discountCents,
        finalCents: parsed.data.subtotalCents - discountCents,
        remainingAfterCents: voucher.remainingAmountCents - discountCents,
      };
    }

    // 3. Check ReferralCode
    const referral = await prisma.referralCode.findUnique({ where: { code } });
    if (referral) {
      if (!referral.isActive) {
        throw new ApiError(400, "VALIDATION_ERROR", "Deze vriendencode is niet meer actief.");
      }
      const discountCents = Math.min(parsed.data.subtotalCents, referral.friendRewardCents);
      return {
        kind: "REFERRAL" as const,
        code: referral.code,
        description: `Vriendenkorting via ${referral.ownerName} (€${(referral.friendRewardCents / 100).toFixed(2)})`,
        discountCents,
        finalCents: parsed.data.subtotalCents - discountCents,
      };
    }

    throw new ApiError(404, "NOT_FOUND", "Onbekende kortings-, cadeaubon- of vriendencode.");
  });
}
