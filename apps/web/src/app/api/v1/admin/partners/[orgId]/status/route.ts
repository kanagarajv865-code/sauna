import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAdminAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const partnerUpdateSchema = z.object({
  status: z.enum(["ONBOARDING", "ACTIVE", "SUSPENDED"]).optional(),
  commissionOverrideBps: z.number().int().min(0).max(5000).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ orgId: string }> },
) {
  return runApiHandler(async () => {
    const principal = assertAdminAccess(await getServerAuthPrincipal(request.headers));
    const { orgId } = await context.params;

    const body: unknown = await request.json().catch(() => null);
    const parsed = partnerUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige partnerstatus.");
    }

    const existing = await prisma.partnerOrganization.findUnique({ where: { id: orgId } });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Partnerorganisatie niet gevonden.");
    }

    const updated = await prisma.partnerOrganization.update({
      where: { id: orgId },
      data: {
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.commissionOverrideBps !== undefined
          ? { commissionOverrideBps: parsed.data.commissionOverrideBps }
          : {}),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        partnerOrgId: orgId,
        action: "admin.partner.update_status",
        targetType: "partner_organization",
        targetId: orgId,
        metadataJson: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          commissionOverrideBps: updated.commissionOverrideBps,
        },
      },
    });

    return { partner: updated };
  });
}
