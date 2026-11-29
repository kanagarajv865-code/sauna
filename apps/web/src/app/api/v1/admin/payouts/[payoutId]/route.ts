import { z } from "zod";
import { prisma } from "@privesauna/db";
import { sendTransactionalNotification } from "@privesauna/notifications";
import { ApiError, assertAdminAccess, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const payoutUpdateSchema = z.object({
  status: z.enum(["APPROVED", "PAID"]),
  sepaReference: z.string().trim().max(120).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ payoutId: string }> },
) {
  return runApiHandler(async () => {
    const principal = assertAdminAccess(await getServerAuthPrincipal(request.headers));
    const { payoutId } = await context.params;

    const body: unknown = await request.json().catch(() => null);
    const parsed = payoutUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige uitbetalingsstatus.");
    }

    const payout = await prisma.partnerPayout.findUnique({
      where: { id: payoutId },
      include: {
        partnerOrg: {
          include: {
            members: {
              where: { role: "OWNER" },
              include: { user: { select: { email: true, name: true } } },
              take: 1,
            },
          },
        },
      },
    });
    if (!payout) {
      throw new ApiError(404, "NOT_FOUND", "Uitbetaling niet gevonden.");
    }

    const sepaRef =
      parsed.data.sepaReference ??
      payout.sepaReference ??
      (parsed.data.status === "PAID" ? `SEPA-${payout.id.slice(-8).toUpperCase()}` : null);

    const updated = await prisma.partnerPayout.update({
      where: { id: payoutId },
      data: {
        status: parsed.data.status,
        sepaReference: sepaRef,
        ...(parsed.data.status === "PAID" ? { paidAt: new Date() } : {}),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        partnerOrgId: payout.partnerOrgId,
        action: "admin.payout.update_status",
        targetType: "partner_payout",
        targetId: payoutId,
        metadataJson: {
          previousStatus: payout.status,
          nextStatus: updated.status,
          sepaReference: sepaRef,
        },
      },
    });

    if (parsed.data.status === "PAID") {
      const recipientEmail = payout.partnerOrg.members[0]?.user.email ?? null;
      if (recipientEmail) {
        const appUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
        await sendTransactionalNotification({
          idempotencyKey: `payout-paid:${payout.id}`,
          templateKey: "PAYOUT_STATEMENT",
          locale: "nl",
          recipientEmail,
          recipientName: payout.partnerOrg.members[0]?.user.name ?? payout.partnerOrg.tradeName,
          partnerOrgId: payout.partnerOrgId,
          payload: {
            partnerTradeName: payout.partnerOrg.tradeName,
            payoutPeriodLabel: `${payout.periodStart.toISOString().slice(0, 10)} t/m ${payout.periodEnd
              .toISOString()
              .slice(0, 10)}`,
            netCents: payout.netCents,
            sepaReference: sepaRef,
            actionUrl: `${appUrl}/nl/partner/financien`,
          },
        }).catch(() => null);
      }
    }

    return { payout: updated };
  });
}
