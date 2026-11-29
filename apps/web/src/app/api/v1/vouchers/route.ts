import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, parseEnv } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimits, hashRateLimitSubject } from "@/lib/rate-limit";
import { generateVoucherCode } from "@/lib/seo";

export const dynamic = "force-dynamic";

const purchaseVoucherSchema = z.object({
  amountCents: z.number().int().min(2500).max(100_000),
  purchaserName: z.string().trim().min(2).max(120),
  purchaserEmail: z.string().trim().email().max(180),
  recipientName: z.string().trim().min(2).max(120),
  recipientEmail: z.string().trim().email().max(180).optional().or(z.literal("")),
  personalMessage: z.string().trim().max(400).optional(),
});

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

    return {
      voucher: {
        code: voucher.code,
        status: voucher.status,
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
    if (env.PAYMENTS_PROVIDER !== "stub") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Direct aanmaken van cadeaubonnen zonder betaling is alleen beschikbaar in sandbox-modus.",
      );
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

    const voucher = await prisma.giftVoucher.create({
      data: {
        code: generateVoucherCode(),
        initialAmountCents: parsed.data.amountCents,
        remainingAmountCents: parsed.data.amountCents,
        purchaserName: parsed.data.purchaserName,
        purchaserEmail: parsed.data.purchaserEmail.toLowerCase(),
        recipientName: parsed.data.recipientName,
        recipientEmail: parsed.data.recipientEmail ? parsed.data.recipientEmail.toLowerCase() : null,
        personalMessage: parsed.data.personalMessage ?? null,
        status: "ACTIVE",
        expiresAt,
      },
    });

    return {
      voucher: {
        id: voucher.id,
        code: voucher.code,
        amountCents: voucher.initialAmountCents,
        remainingAmountCents: voucher.remainingAmountCents,
        recipientName: voucher.recipientName,
        expiresAt: voucher.expiresAt.toISOString(),
        sandboxIssued: true,
      },
    };
  }, 201);
}
