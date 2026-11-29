import { z } from "zod";
import { buildPartnerPayouts } from "@privesauna/payments";
import { ApiError, assertAdminAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const buildPayoutsSchema = z.object({
  periodStart: z.string().datetime({ offset: true }),
  periodEnd: z.string().datetime({ offset: true }),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminAccess(await getServerAuthPrincipal(request.headers));

    await enforceRateLimit({
      request,
      scope: "admin-payouts-post",
      limit: 10,
      windowMs: 60_000,
      subjectKey: principal.userId,
    });

    const body: unknown = await request.json().catch(() => null);
    const parsed = buildPayoutsSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige payout-periode.", {
        issues: parsed.error.issues,
      });
    }

    const payouts = await buildPartnerPayouts({
      periodStart: new Date(parsed.data.periodStart),
      periodEnd: new Date(parsed.data.periodEnd),
    });
    return { payouts };
  }, 201);
}
