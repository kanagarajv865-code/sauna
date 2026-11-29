import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  ADMIN_FINANCE_ROLES,
  ADMIN_OPERATIONS_ROLES,
  ApiError,
} from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const partnerUpdateSchema = z
  .object({
    status: z.enum(["ONBOARDING", "ACTIVE", "SUSPENDED"]).optional(),
    commissionOverrideBps: z.number().int().min(0).max(5000).nullable().optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.commissionOverrideBps !== undefined,
    { message: "Geef een nieuwe status of commissie-override op." },
  );

export async function PATCH(
  request: Request,
  context: { params: Promise<{ orgId: string }> },
) {
  return runApiHandler(async () => {
    const rawPrincipal = await getServerAuthPrincipal(request.headers);
    const { orgId } = await context.params;

    const body: unknown = await request.json().catch(() => null);
    const parsed = partnerUpdateSchema.safeParse(body);
    if (!parsed.success) {
      // Ensure unauthenticated / non-admin callers still get 401/403 before 400
      assertAdminRouteAccess(rawPrincipal, ADMIN_FINANCE_ROLES, { sensitive: true });
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige partnerstatus.");
    }

    const principal =
      parsed.data.status !== undefined
        ? assertAdminRouteAccess(rawPrincipal, ADMIN_OPERATIONS_ROLES, { sensitive: true })
        : assertAdminRouteAccess(rawPrincipal, ADMIN_FINANCE_ROLES, { sensitive: true });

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
        action:
          parsed.data.status !== undefined
            ? "admin.partner.update_status"
            : "admin.partner.update_commission",
        targetType: "partner_organization",
        targetId: orgId,
        metadataJson: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          previousCommissionOverrideBps: existing.commissionOverrideBps,
          commissionOverrideBps: updated.commissionOverrideBps,
        },
      },
    });

    return { partner: updated };
  });
}
