import { z } from "zod";
import {
  calculateSuiteQuote,
  validateDiscountCode,
} from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { enforceRateLimit, enforceRateLimits } from "@/lib/rate-limit";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const optionalDiscountCodeSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(3).max(60).optional(),
);

const optionalEmailSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().email().max(254).optional(),
);

const quoteSchema = z.object({
  durationMins: z.number().int().min(30).max(1440),
  guestCount: z.number().int().min(1).max(24),
  extrasCents: z.number().int().min(0).optional(),
  discountCode: optionalDiscountCodeSchema,
  customerEmail: optionalEmailSchema,
});

export async function POST(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "suites-quote",
      limit: 60,
      windowMs: 60_000,
    });

    const { suiteId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = quoteSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige prijsaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    if (parsed.data.discountCode) {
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
    }

    const suite = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: {
        location: true,
        durationOptions: { where: { isActive: true } },
      },
    });

    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }
    if (suite.status !== "ACTIVE" || suite.location.status !== "ACTIVE") {
      throw new ApiError(409, "SUITE_INACTIVE", "Deze suite is momenteel niet boekbaar.");
    }

    const baseQuote = calculateSuiteQuote({
      suite,
      durationOptions: suite.durationOptions,
      durationMins: parsed.data.durationMins,
      guestCount: parsed.data.guestCount,
      ...(parsed.data.extrasCents !== undefined
        ? { extrasCents: parsed.data.extrasCents }
        : {}),
    });

    if (!parsed.data.discountCode) {
      return { suiteId: suite.id, quote: baseQuote };
    }

    const principal = await getServerAuthPrincipal(request.headers);
    const validated = await validateDiscountCode({
      code: parsed.data.discountCode,
      subtotalCents: baseQuote.totalCents,
      partnerOrgId: suite.location.partnerOrgId,
      customerEmail: parsed.data.customerEmail ?? principal?.email ?? null,
      customerUserId: principal?.userId ?? null,
    });

    const discountedQuote = calculateSuiteQuote({
      suite,
      durationOptions: suite.durationOptions,
      durationMins: parsed.data.durationMins,
      guestCount: parsed.data.guestCount,
      ...(parsed.data.extrasCents !== undefined
        ? { extrasCents: parsed.data.extrasCents }
        : {}),
      discountCents: validated.discountCents,
    });

    return {
      suiteId: suite.id,
      quote: discountedQuote,
      appliedDiscount: {
        kind: validated.kind,
        code: validated.code,
        description: validated.description,
        discountCents: validated.discountCents,
      },
    };
  });
}
