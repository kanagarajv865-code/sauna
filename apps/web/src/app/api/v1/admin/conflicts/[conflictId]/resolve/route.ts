import { z } from "zod";
import { resolveBookingConflict } from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { ADMIN_MODERATION_ROLES, ApiError } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const resolveSchema = z.object({
  status: z.enum(["RESOLVED", "DISMISSED"]).default("RESOLVED"),
  resolutionNotes: z.string().trim().min(3).max(1000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ conflictId: string }> },
) {
  return runApiHandler(async () => {
    const { conflictId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const admin = assertAdminRouteAccess(principal, ADMIN_MODERATION_ROLES);

    const body: unknown = await request.json().catch(() => null);
    const parsed = resolveSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige oplossingsgegevens.", {
        issues: parsed.error.issues,
      });
    }

    const updated = await resolveBookingConflict({
      conflictId,
      status: parsed.data.status,
      resolvedByUserId: admin.userId,
      resolutionNotes: parsed.data.resolutionNotes,
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        actorRole: admin.platformRole,
        action: "ADMIN_RESOLVE_BOOKING_CONFLICT",
        targetType: "BookingConflict",
        targetId: updated.id,
        metadataJson: {
          status: updated.status,
          conflictType: updated.conflictType,
          resolutionNotes: parsed.data.resolutionNotes,
        },
      },
    });

    return { conflict: updated };
  });
}
