import { z } from "zod";
import {
  isPgUniqueViolation,
  resolveEffectiveVoucherStatus,
} from "@privesauna/booking-engine";
import { Prisma, prisma } from "@privesauna/db";
import {
  ADMIN_PLATFORM_ROLES,
  ADMIN_PROMO_WRITE_ROLES,
  ApiError,
} from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const createPromoSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/),
    description: z.string().trim().min(2).max(200),
    discountType: z.enum(["PERCENT_BPS", "FIXED_CENTS"]),
    value: z.number().int().min(100).max(100_000),
    minSubtotalCents: z.number().int().min(0).default(0),
    maxRedemptions: z.number().int().min(1).nullable().optional(),
    validFrom: z.string().datetime({ offset: true }).optional(),
    validTo: z.string().datetime({ offset: true }).nullable().optional(),
    partnerOrgId: z.string().trim().min(1).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === "PERCENT_BPS" && data.value > 10_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: "Percentagekorting mag niet hoger zijn dan 100% (10000 bps).",
      });
    }
    if (data.validFrom && data.validTo) {
      if (new Date(data.validTo) <= new Date(data.validFrom)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["validTo"],
          message: "Einddatum moet na de startdatum liggen.",
        });
      }
    }
  });

const updatePromoSchema = z.object({
  id: z.string().trim().min(1),
  isActive: z.boolean().optional(),
  description: z.string().trim().min(2).max(200).optional(),
  minSubtotalCents: z.number().int().min(0).optional(),
  maxRedemptions: z.number().int().min(1).nullable().optional(),
  validTo: z.string().datetime({ offset: true }).nullable().optional(),
});

function isPrismaUniqueError(error: unknown): boolean {
  return (
    isPgUniqueViolation(error) ||
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002")
  );
}

export async function GET(request: Request) {
  return runApiHandler(async () => {
    assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_PLATFORM_ROLES,
    );

    const now = new Date();
    const [promos, rawVouchers, subscriberCount] = await Promise.all([
      prisma.promoCode.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.giftVoucher.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.newsletterSubscriber.count({ where: { unsubscribedAt: null } }),
    ]);

    const vouchers = rawVouchers.map((v) => {
      const effectiveStatus = resolveEffectiveVoucherStatus(v, now);
      return {
        ...v,
        status: effectiveStatus,
        isExpired: effectiveStatus === "EXPIRED",
      };
    });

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

    const now = new Date();
    const normalizedCode = parsed.data.code.toUpperCase();
    const validFrom = parsed.data.validFrom ? new Date(parsed.data.validFrom) : now;
    const validTo = parsed.data.validTo ? new Date(parsed.data.validTo) : null;

    if (validTo && validTo <= now) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "De vervaldatum van een nieuwe kortingscode moet in de toekomst liggen.",
      );
    }

    if (parsed.data.partnerOrgId) {
      const org = await prisma.partnerOrganization.findUnique({
        where: { id: parsed.data.partnerOrgId },
        select: { id: true },
      });
      if (!org) {
        throw new ApiError(
          404,
          "NOT_FOUND",
          "Opgegeven partnerorganisatie niet gevonden.",
        );
      }
    }

    // Prevent cross-namespace collisions with gift vouchers or referral codes.
    const [existingVoucher, existingReferral] = await Promise.all([
      prisma.giftVoucher.findUnique({ where: { code: normalizedCode }, select: { id: true } }),
      prisma.referralCode.findUnique({ where: { code: normalizedCode }, select: { id: true } }),
    ]);
    if (existingVoucher || existingReferral) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Deze code is al in gebruik als cadeaubon of vriendencode.",
      );
    }

    let promo;
    try {
      promo = await prisma.promoCode.create({
        data: {
          code: normalizedCode,
          description: parsed.data.description,
          discountType: parsed.data.discountType,
          value: parsed.data.value,
          minSubtotalCents: parsed.data.minSubtotalCents,
          maxRedemptions: parsed.data.maxRedemptions ?? null,
          validFrom,
          validTo,
          partnerOrgId: parsed.data.partnerOrgId ?? null,
        },
      });
    } catch (error) {
      if (isPrismaUniqueError(error)) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Er bestaat al een kortingscode met deze code.",
        );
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
        metadataJson: {
          code: promo.code,
          discountType: promo.discountType,
          value: promo.value,
          partnerOrgId: promo.partnerOrgId,
        },
      },
    });

    return { promo };
  }, 201);
}

export async function PATCH(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_PROMO_WRITE_ROLES,
      { sensitive: true },
    );

    const body: unknown = await request.json().catch(() => null);
    const parsed = updatePromoSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige updategegevens voor kortingscode.", {
        issues: parsed.error.issues,
      });
    }

    const existing = await prisma.promoCode.findUnique({
      where: { id: parsed.data.id },
    });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Kortingscode niet gevonden.");
    }

    if (
      parsed.data.maxRedemptions !== undefined &&
      parsed.data.maxRedemptions !== null &&
      parsed.data.maxRedemptions < existing.redemptionCount
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `Maximaal aantal verzilveringen mag niet lager zijn dan het huidige aantal (${existing.redemptionCount}).`,
      );
    }

    const nextValidTo =
      parsed.data.validTo !== undefined
        ? parsed.data.validTo
          ? new Date(parsed.data.validTo)
          : null
        : existing.validTo;

    if (nextValidTo && nextValidTo <= existing.validFrom) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Einddatum moet na de startdatum liggen.",
      );
    }

    const promo = await prisma.promoCode.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.minSubtotalCents !== undefined
          ? { minSubtotalCents: parsed.data.minSubtotalCents }
          : {}),
        ...(parsed.data.maxRedemptions !== undefined
          ? { maxRedemptions: parsed.data.maxRedemptions }
          : {}),
        ...(parsed.data.validTo !== undefined ? { validTo: nextValidTo } : {}),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        action: "admin.promo.update",
        targetType: "promo_code",
        targetId: promo.id,
        metadataJson: {
          code: promo.code,
          isActive: promo.isActive,
          maxRedemptions: promo.maxRedemptions,
          validTo: promo.validTo?.toISOString() ?? null,
        },
      },
    });

    return { promo };
  });
}
