import { z } from "zod";
import { prisma } from "@privesauna/db";
import { buildPartnerPayouts } from "@privesauna/payments";
import { ADMIN_FINANCE_ROLES, ApiError } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const buildPayoutsSchema = z.object({
  periodStart: z.string().datetime({ offset: true }),
  periodEnd: z.string().datetime({ offset: true }),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_FINANCE_ROLES,
      { sensitive: true },
    );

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

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        action: "admin.payout.build_batch",
        targetType: "partner_payout",
        metadataJson: {
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          payoutCount: payouts.length,
          payoutIds: payouts.map((p) => p.payoutId),
        },
      },
    });

    return { payouts };
  }, 201);
}
