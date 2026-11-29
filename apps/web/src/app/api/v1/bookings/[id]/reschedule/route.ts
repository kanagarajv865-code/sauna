import { z } from "zod";
import { rescheduleBooking } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  ADMIN_MODERATION_ROLES,
  ApiError,
  assertAdminAccess,
  assertAuthenticated,
  canAccessPartnerOrg,
  hasAdminPermission,
  isAdminMfaRequired,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const rescheduleSchema = z.object({
  newGuestStartUtc: z.string().datetime({ offset: true }),
  newGuestEndUtc: z.string().datetime({ offset: true }),
  newSuiteId: z.string().min(1).optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    const { id } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    await enforceRateLimits([
      {
        request,
        scope: "booking-reschedule-ip",
        limit: 10,
        windowMs: 60_000,
      },
      {
        request,
        scope: "booking-reschedule-user",
        limit: 10,
        windowMs: 60_000,
        subjectKey: principal.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = rescheduleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige verplaatsingsaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { suite: { include: { location: true } } },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const partnerOrgId = booking.suite.location.partnerOrgId;
    let actorRole: "CUSTOMER" | "PARTNER" | "ADMIN";
    if (booking.customerId === principal.userId) {
      actorRole = "CUSTOMER";
    } else if (
      canAccessPartnerOrg(principal, booking.partnerOrgId) &&
      canAccessPartnerOrg(principal, partnerOrgId)
    ) {
      actorRole = "PARTNER";
    } else if (hasAdminPermission(principal, ADMIN_MODERATION_ROLES)) {
      assertAdminAccess(principal, {
        allowedRoles: ADMIN_MODERATION_ROLES,
        requireMfa: isAdminMfaRequired(),
      });
      actorRole = "ADMIN";
    } else {
      throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet verplaatsen.");
    }

    return rescheduleBooking({
      bookingId: id,
      newGuestStartUtc: new Date(parsed.data.newGuestStartUtc),
      newGuestEndUtc: new Date(parsed.data.newGuestEndUtc),
      ...(parsed.data.newSuiteId !== undefined
        ? { newSuiteId: parsed.data.newSuiteId }
        : {}),
      actorRole,
      actorUserId: principal.userId,
      partnerOrgId: actorRole === "PARTNER" ? partnerOrgId : null,
      reason: parsed.data.reason ?? null,
    });
  });
}
