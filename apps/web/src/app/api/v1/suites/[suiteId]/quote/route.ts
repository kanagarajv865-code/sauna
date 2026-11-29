import { z } from "zod";
import { calculateSuiteQuote } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const quoteSchema = z.object({
  durationMins: z.number().int().min(30).max(1440),
  guestCount: z.number().int().min(1).max(24),
  extrasCents: z.number().int().min(0).optional(),
  discountCents: z.number().int().min(0).optional(),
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

    const quote = calculateSuiteQuote({
      suite,
      durationOptions: suite.durationOptions,
      durationMins: parsed.data.durationMins,
      guestCount: parsed.data.guestCount,
      ...(parsed.data.extrasCents !== undefined
        ? { extrasCents: parsed.data.extrasCents }
        : {}),
      ...(parsed.data.discountCents !== undefined
        ? { discountCents: parsed.data.discountCents }
        : {}),
    });

    return { suiteId: suite.id, quote };
  });
}
