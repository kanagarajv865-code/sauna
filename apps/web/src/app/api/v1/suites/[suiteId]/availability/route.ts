import { z } from "zod";
import { getSuiteAvailability } from "@privesauna/booking-engine";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";
import { isValidLocalDateString } from "@/lib/storefront-shared";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  date: z
    .string()
    .refine(isValidLocalDateString, "Datum moet een geldige kalenderdatum (YYYY-MM-DD) zijn."),
  duration_mins: z.coerce.number().int().min(30).max(1440).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "suites-availability",
      limit: 60,
      windowMs: 60_000,
    });

    const { suiteId } = await context.params;
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      date: url.searchParams.get("date"),
      duration_mins: url.searchParams.get("duration_mins") ?? undefined,
    });

    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige beschikbaarheidsparameters.", {
        issues: parsed.error.issues,
      });
    }

    const availability = await getSuiteAvailability({
      suiteId,
      localDate: parsed.data.date,
      ...(parsed.data.duration_mins !== undefined
        ? { durationMins: parsed.data.duration_mins }
        : {}),
    });

    return { availability };
  });
}
