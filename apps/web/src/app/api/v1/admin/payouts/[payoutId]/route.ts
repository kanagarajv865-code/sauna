import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  normalizeNotificationLocale,
  sendTransactionalNotification,
} from "@privesauna/notifications";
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
              orderBy: { createdAt: "asc" },
              include: { user: { select: { email: true, name: true, locale: true } } },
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

    if (parsed.data.status === "PAID" && payout.status !== "PAID") {
      const partnerOwner = payout.partnerOrg.members[0]?.user ?? null;
      const recipientEmail = partnerOwner?.email ?? null;
      if (recipientEmail) {
        const partnerLocale = normalizeNotificationLocale(partnerOwner?.locale);
        const periodSeparator =
          partnerLocale === "en" ? "to" : partnerLocale === "de" ? "bis" : "t/m";
        const appUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
        await sendTransactionalNotification({
          idempotencyKey: `payout-paid:${payout.id}`,
          templateKey: "PAYOUT_STATEMENT",
          locale: partnerLocale,
          recipientEmail,
          recipientName: partnerOwner?.name ?? payout.partnerOrg.tradeName,
          partnerOrgId: payout.partnerOrgId,
          payload: {
            partnerTradeName: payout.partnerOrg.tradeName,
            payoutPeriodLabel: `${payout.periodStart.toISOString().slice(0, 10)} ${periodSeparator} ${payout.periodEnd
              .toISOString()
              .slice(0, 10)}`,
            netCents: payout.netCents,
            sepaReference: sepaRef,
            actionUrl: `${appUrl}/${partnerLocale}/partner/financien`,
          },
        }).catch((error) => {
          console.error("[notifications] payout statement notification failed", {
            payoutId: payout.id,
            error,
          });
        });
      }
    }

    return { payout: updated };
  });
}
