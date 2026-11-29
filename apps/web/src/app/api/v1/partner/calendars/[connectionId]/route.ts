import { z } from "zod";
import {
  disconnectCalendarConnection,
  updateCalendarConnectionSettings,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  PARTNER_MANAGER_ROLES,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  externalCalendarName: z.string().trim().min(1).max(120).optional(),
  applyBuffersToExternal: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  return runApiHandler(async () => {
    const { connectionId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const conn = await prisma.calendarConnection.findUnique({
      where: { id: connectionId },
    });
    if (!conn) {
      throw new ApiError(404, "NOT_FOUND", "Agenda-koppeling niet gevonden.");
    }

    const membership = assertPartnerOrgAccess(
      principal,
      conn.partnerOrgId,
      PARTNER_MANAGER_ROLES,
    );

    const body: unknown = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige instellingen.", {
        issues: parsed.error.issues,
      });
    }

    const updated = await updateCalendarConnectionSettings({
      connectionId: conn.id,
      partnerOrgId: membership.partnerOrgId,
      externalCalendarName: parsed.data.externalCalendarName,
      applyBuffersToExternal: parsed.data.applyBuffersToExternal,
    });

    return {
      connection: {
        id: updated.id,
        provider: updated.provider,
        accessMode: updated.accessMode,
        externalCalendarName: updated.externalCalendarName,
        applyBuffersToExternal: updated.applyBuffersToExternal,
        healthStatus: updated.healthStatus,
      },
    };
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  return runApiHandler(async () => {
    const { connectionId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const conn = await prisma.calendarConnection.findUnique({
      where: { id: connectionId },
    });
    if (!conn) {
      throw new ApiError(404, "NOT_FOUND", "Agenda-koppeling niet gevonden.");
    }

    const membership = assertPartnerOrgAccess(
      principal,
      conn.partnerOrgId,
      PARTNER_MANAGER_ROLES,
    );

    return disconnectCalendarConnection({
      connectionId: conn.id,
      partnerOrgId: membership.partnerOrgId,
    });
  });
}
