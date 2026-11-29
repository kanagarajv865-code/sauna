import { z } from "zod";
import { buildPartnerPayouts } from "@privesauna/payments";
import { ApiError, assertAdminAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const buildPayoutsSchema = z.object({
  periodStart: z.string().datetime({ offset: true }),
  periodEnd: z.string().datetime({ offset: true }),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    assertAdminAccess(await getServerAuthPrincipal(request.headers));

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
