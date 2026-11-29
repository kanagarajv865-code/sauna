import { z } from "zod";
import { cancelBooking } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertAuthenticated,
  canAccessPartnerOrg,
  isAdminRole,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const cancelSchema = z.object({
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

    const body: unknown = await request.json().catch(() => ({}));
    const parsed = cancelSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige annuleringsaanvraag.", {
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
    let cancelledBy: "CUSTOMER" | "PARTNER" | "ADMIN";
    if (booking.customerId === principal.userId) {
      cancelledBy = "CUSTOMER";
    } else if (canAccessPartnerOrg(principal, partnerOrgId)) {
      cancelledBy = "PARTNER";
    } else if (isAdminRole(principal.platformRole)) {
      cancelledBy = "ADMIN";
    } else {
      throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet annuleren.");
    }

    return cancelBooking({
      bookingId: id,
      cancelledBy,
      actorUserId: principal.userId,
      partnerOrgId: cancelledBy === "PARTNER" ? partnerOrgId : null,
      reason: parsed.data.reason ?? null,
    });
  });
}
