import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertAuthenticated,
  canAccessPartnerOrg,
  isAdminRole,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    const { id } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        suite: { include: { location: true } },
        statusHistory: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const isOwner = booking.customerId === principal.userId;
    const isPartner = canAccessPartnerOrg(principal, booking.suite.location.partnerOrgId);
    const isAdmin = isAdminRole(principal.platformRole);

    if (!isOwner && !isPartner && !isAdmin) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze boeking.");
    }

    return {
      booking: {
        id: booking.id,
        bookingNumber: booking.bookingNumber,
        locationId: booking.locationId,
        suiteId: booking.suiteId,
        suiteName: booking.suite.name,
        locationName: booking.suite.location.name,
        customerName: booking.customerName,
        customerEmail: booking.customerEmail,
        customerPhone: booking.customerPhone,
        guestStartUtc: booking.guestStartUtc.toISOString(),
        guestEndUtc: booking.guestEndUtc.toISOString(),
        effectiveStartUtc: booking.effectiveStartUtc.toISOString(),
        effectiveEndUtc: booking.effectiveEndUtc.toISOString(),
        durationMins: booking.durationMins,
        guestCount: booking.guestCount,
        source: booking.source,
        status: booking.status,
        currency: "EUR",
        subtotalCents: booking.subtotalCents,
        extrasCents: booking.extrasCents,
        discountCents: booking.discountCents,
        vatCents: booking.vatCents,
        totalCents: booking.totalCents,
        cancellationPolicy: booking.cancellationPolicySnapshotJson,
        statusHistory: booking.statusHistory.map((h) => ({
          id: h.id,
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          reason: h.reason,
          createdAt: h.createdAt.toISOString(),
        })),
      },
    };
  });
}
