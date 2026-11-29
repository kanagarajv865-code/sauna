import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  normalizeNotificationLocale,
  sendTransactionalNotification,
} from "@privesauna/notifications";
import { ADMIN_OPERATIONS_ROLES, ApiError, parseEnv } from "@privesauna/shared";
import { buildLocalizedUrl } from "@/i18n/urls";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "ACTIVE", "PAUSED", "REJECTED"]),
  reason: z.string().trim().max(500).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ locationId: string }> },
) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_OPERATIONS_ROLES,
      { sensitive: true },
    );
    const { locationId } = await context.params;

    const body: unknown = await request.json().catch(() => null);
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Geef een geldige nieuwe status op.");
    }

    const location = await prisma.location.findUnique({
      where: { id: locationId },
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
    if (!location) {
      throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
    }

    const nextStatus = parsed.data.status;
    if (nextStatus === "ACTIVE" && location.partnerOrg.status === "SUSPENDED") {
      throw new ApiError(
        409,
        "CONFLICT",
        "Kan locatie niet activeren terwijl de partnerorganisatie gepauzeerd is. Activeer eerst de partner.",
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const updatedLocation = await tx.location.update({
        where: { id: locationId },
        data: { status: nextStatus },
      });

      if (nextStatus === "ACTIVE" && location.partnerOrg.status === "ONBOARDING") {
        await tx.partnerOrganization.update({
          where: { id: location.partnerOrgId },
          data: { status: "ACTIVE" },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          partnerOrgId: location.partnerOrgId,
          action:
            nextStatus === "ACTIVE"
              ? "admin.location.approve"
              : nextStatus === "REJECTED"
                ? "admin.location.reject"
                : "admin.location.update_status",
          targetType: "location",
          targetId: location.id,
          metadataJson: {
            previousStatus: location.status,
            nextStatus,
            reason: parsed.data.reason ?? null,
          },
        },
      });

      return updatedLocation;
    });

    const partnerOwner = location.partnerOrg.members[0]?.user ?? null;
    const recipientEmail = partnerOwner?.email ?? null;
    const recipientName = partnerOwner?.name ?? location.partnerOrg.tradeName;
    const partnerLocale = normalizeNotificationLocale(partnerOwner?.locale);
    const appUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

    if (
      recipientEmail &&
      (nextStatus === "ACTIVE" || nextStatus === "REJECTED") &&
      nextStatus !== location.status
    ) {
      await sendTransactionalNotification({
        idempotencyKey: `loc-status:${location.id}:${nextStatus}:${location.updatedAt.toISOString()}`,
        templateKey:
          nextStatus === "ACTIVE" ? "PARTNER_LOCATION_APPROVED" : "PARTNER_LOCATION_REJECTED",
        locale: partnerLocale,
        recipientEmail,
        recipientName,
        partnerOrgId: location.partnerOrgId,
        payload: {
          locationName: location.name,
          reason: parsed.data.reason ?? null,
          actionUrl: buildLocalizedUrl(appUrl, partnerLocale, "/partner/locaties"),
        },
      }).catch((error) => {
        console.error("[notifications] location status notification failed", {
          locationId: location.id,
          nextStatus,
          error,
        });
      });
    }

    return { location: updated };
  });
}
