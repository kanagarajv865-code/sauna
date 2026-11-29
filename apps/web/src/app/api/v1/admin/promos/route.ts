import { z } from "zod";
import { isPgUniqueViolation } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  ADMIN_PLATFORM_ROLES,
  ADMIN_PROMO_WRITE_ROLES,
  ApiError,
} from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const createPromoSchema = z
  .object({
    code: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/),
    description: z.string().trim().min(2).max(200),
    discountType: z.enum(["PERCENT_BPS", "FIXED_CENTS"]),
    value: z.number().int().min(100).max(50_000),
    minSubtotalCents: z.number().int().min(0).default(0),
    maxRedemptions: z.number().int().min(1).nullable().optional(),
    validTo: z.string().datetime({ offset: true }).nullable().optional(),
    partnerOrgId: z.string().min(1).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === "PERCENT_BPS" && data.value > 10_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: "Percentagekorting mag maximaal 100% (10000 bps) zijn.",
      });
    }
  });

export async function GET(request: Request) {
  return runApiHandler(async () => {
    assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_PLATFORM_ROLES,
    );

    const [promos, vouchers, subscriberCount] = await Promise.all([
      prisma.promoCode.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.giftVoucher.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.newsletterSubscriber.count({ where: { unsubscribedAt: null } }),
    ]);

    return { promos, vouchers, subscriberCount };
  });
}

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_PROMO_WRITE_ROLES,
      { sensitive: true },
    );

    const body: unknown = await request.json().catch(() => null);
    const parsed = createPromoSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige kortingscode.", {
        issues: parsed.error.issues,
      });
    }

    if (parsed.data.partnerOrgId) {
      const partner = await prisma.partnerOrganization.findUnique({
        where: { id: parsed.data.partnerOrgId },
        select: { id: true },
      });
      if (!partner) {
        throw new ApiError(404, "NOT_FOUND", "Partnerorganisatie niet gevonden.");
      }
    }

    let promo;
    try {
      promo = await prisma.promoCode.create({
        data: {
          code: parsed.data.code.toUpperCase(),
          description: parsed.data.description,
          discountType: parsed.data.discountType,
          value: parsed.data.value,
          minSubtotalCents: parsed.data.minSubtotalCents,
          maxRedemptions: parsed.data.maxRedemptions ?? null,
          validTo: parsed.data.validTo ? new Date(parsed.data.validTo) : null,
          partnerOrgId: parsed.data.partnerOrgId ?? null,
        },
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new ApiError(409, "CONFLICT", "Deze kortingscode bestaat al.");
      }
      throw error;
    }

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        partnerOrgId: promo.partnerOrgId,
        action: "admin.promo.create",
        targetType: "promo_code",
        targetId: promo.id,
        metadataJson: { code: promo.code, discountType: promo.discountType, value: promo.value },
      },
    });

    return { promo };
  }, 201);
}
