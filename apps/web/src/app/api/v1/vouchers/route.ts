import { z } from "zod";
import { resolveEffectiveVoucherStatus } from "@privesauna/booking-engine";
import { Prisma, prisma } from "@privesauna/db";
import {
  ADMIN_FINANCE_ROLES,
  ApiError,
  assertAdminAccess,
  isAdminMfaRequired,
  parseEnv,
} from "@privesauna/shared";
import { enforceRateLimits, hashRateLimitSubject } from "@/lib/rate-limit";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { generateVoucherCode } from "@/lib/seo";

export const dynamic = "force-dynamic";

const optionalEmailSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().email().max(180).optional(),
);

const purchaseVoucherSchema = z.object({
  amountCents: z.number().int().min(2500).max(100_000),
  purchaserName: z.string().trim().min(2).max(120),
  purchaserEmail: z.string().trim().email().max(180),
  recipientName: z.string().trim().min(2).max(120),
  recipientEmail: optionalEmailSchema,
  personalMessage: z.string().trim().max(400).optional(),
});

function isPrismaUniqueError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function GET(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "vouchers-lookup-ip",
        limit: 15,
        windowMs: 60_000,
      },
      {
        request,
        scope: "vouchers-lookup-hour",
        limit: 60,
        windowMs: 60 * 60_000,
      },
    ]);

    const url = new URL(request.url);
    const code = url.searchParams.get("code")?.trim().toUpperCase();
    if (!code) {
      throw new ApiError(400, "VALIDATION_ERROR", "Geef een cadeauboncode op (?code=...).");
    }

    const voucher = await prisma.giftVoucher.findUnique({ where: { code } });
    if (!voucher) {
      throw new ApiError(404, "NOT_FOUND", "Cadeaubon niet gevonden.");
    }

    const now = new Date();
    const effectiveStatus = resolveEffectiveVoucherStatus(voucher, now);

    return {
      voucher: {
        code: voucher.code,
        status: effectiveStatus,
        isExpired: effectiveStatus === "EXPIRED",
        initialAmountCents: voucher.initialAmountCents,
        remainingAmountCents: voucher.remainingAmountCents,
        recipientName: voucher.recipientName,
        expiresAt: voucher.expiresAt.toISOString(),
      },
    };
  });
}

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "vouchers-create-ip",
        limit: 5,
        windowMs: 60_000,
      },
      {
        request,
        scope: "vouchers-create-hour",
        limit: 15,
        windowMs: 60 * 60_000,
      },
    ]);

    const env = parseEnv();
    const isStubMode = env.PAYMENTS_PROVIDER === "stub";
    let principal = null;
    if (env.PAYMENTS_PROVIDER !== "stub") {
      principal = assertAdminAccess(await getServerAuthPrincipal(request.headers), {
        allowedRoles: ADMIN_FINANCE_ROLES,
        requireMfa: isAdminMfaRequired(env),
      });
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = purchaseVoucherSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Controleer alle velden voor de cadeaubon.", {
        issues: parsed.error.issues,
      });
    }

    await enforceRateLimits([
      {
        request,
        scope: "vouchers-create-email",
        limit: 5,
        windowMs: 60 * 60_000,
        subjectKey: hashRateLimitSubject(parsed.data.purchaserEmail),
      },
    ]);

    // 2-year statutory NL gift voucher validity
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 2);

    let voucher = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        voucher = await prisma.giftVoucher.create({
          data: {
            code: generateVoucherCode(),
            initialAmountCents: parsed.data.amountCents,
            remainingAmountCents: parsed.data.amountCents,
            purchaserName: parsed.data.purchaserName,
            purchaserEmail: parsed.data.purchaserEmail.toLowerCase(),
            recipientName: parsed.data.recipientName,
            recipientEmail: parsed.data.recipientEmail
              ? parsed.data.recipientEmail.toLowerCase()
              : null,
            personalMessage: parsed.data.personalMessage || null,
            status: "ACTIVE",
            expiresAt,
          },
        });
        break;
      } catch (error) {
        if (isPrismaUniqueError(error) && attempt < 4) {
          continue;
        }
        throw error;
      }
    }

    if (!voucher) {
      throw new ApiError(500, "INTERNAL_ERROR", "Kon geen unieke cadeauboncode genereren.");
    }

    if (!isStubMode && principal) {
      await prisma.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          action: "GIFT_VOUCHER_ADMIN_ISSUED",
          targetType: "GIFT_VOUCHER",
          targetId: voucher.id,
          metadataJson: {
            code: voucher.code,
            amountCents: voucher.initialAmountCents,
          },
        },
      });
    }

    return {
      voucher: {
        id: voucher.id,
        code: voucher.code,
        status: voucher.status,
        amountCents: voucher.initialAmountCents,
        initialAmountCents: voucher.initialAmountCents,
        remainingAmountCents: voucher.remainingAmountCents,
        recipientName: voucher.recipientName,
        expiresAt: voucher.expiresAt.toISOString(),
        sandboxIssued: isStubMode,
      },
    };
  }, 201);
}
