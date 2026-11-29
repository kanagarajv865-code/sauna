import { releaseBookingHold } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ADMIN_MODERATION_ROLES, ApiError, hasAdminPermission } from "@privesauna/shared";
import {
  assertHoldRouteAccess,
  assertSessionOrAuth,
  extractSessionToken,
  getServerAuthPrincipal,
  runApiHandler,
} from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const HOLD_NOT_FOUND_MESSAGE = "Tijdslot-reservering niet gevonden.";

export async function GET(
  request: Request,
  context: { params: Promise<{ holdId: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "holds-get",
      limit: 60,
      windowMs: 60_000,
    });

    const { holdId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const sessionToken = extractSessionToken(request, { allowQueryParam: true });
    assertSessionOrAuth(principal, sessionToken);

    const hold = await prisma.bookingHold.findUnique({
      where: { id: holdId },
      include: {
        suite: { include: { location: true } },
        booking: { select: { id: true, bookingNumber: true, status: true } },
      },
    });

    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", HOLD_NOT_FOUND_MESSAGE);
    }

    assertHoldRouteAccess(principal, hold, sessionToken);

    const now = new Date();
    const isExpired = hold.status === "ACTIVE" && hold.expiresAtUtc.getTime() <= now.getTime();
    const effectiveStatus = isExpired ? "EXPIRED" : hold.status;

    return {
      hold: {
        id: hold.id,
        status: effectiveStatus,
        suiteId: hold.suiteId,
        suiteName: hold.suite.name,
        locationId: hold.suite.locationId,
        partnerOrgId: hold.suite.location.partnerOrgId,
        locationSlug: hold.suite.location.slug,
        locationName: hold.suite.location.name,
        locationCity: hold.suite.location.city,
        cancellationPolicyType: hold.suite.location.cancellationPolicyType,
        depositBps: hold.suite.location.depositBps,
        guestStartUtc: hold.guestStartUtc.toISOString(),
        guestEndUtc: hold.guestEndUtc.toISOString(),
        durationMins: hold.durationMins,
        guestCount: hold.guestCount,
        totalCents: hold.totalCents,
        pricing: hold.pricingSnapshotJson,
        expiresAtUtc: hold.expiresAtUtc.toISOString(),
        remainingSeconds:
          effectiveStatus === "ACTIVE"
            ? Math.max(0, Math.floor((hold.expiresAtUtc.getTime() - now.getTime()) / 1000))
            : 0,
        booking: hold.booking,
      },
    };
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ holdId: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "holds-delete",
      limit: 20,
      windowMs: 60_000,
    });

    const { holdId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const sessionToken = extractSessionToken(request);
    assertSessionOrAuth(principal, sessionToken);

    const hold = await prisma.bookingHold.findUnique({
      where: { id: holdId },
      select: { id: true, userId: true, sessionTokenHash: true },
    });

    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    assertHoldRouteAccess(principal, hold, sessionToken);

    const result = await releaseBookingHold({
      holdId,
      actorUserId: principal?.userId ?? null,
      sessionToken,
      allowAdminOverride: hasAdminPermission(principal, ADMIN_MODERATION_ROLES),
      requireOwnershipProof: true,
    });

    return result;
  });
}
