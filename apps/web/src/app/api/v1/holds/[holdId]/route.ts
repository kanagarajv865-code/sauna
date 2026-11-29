import { releaseBookingHold, verifySessionTokenHash } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ADMIN_MODERATION_ROLES, ApiError, hasAdminPermission } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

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
    const url = new URL(request.url);
    const sessionToken =
      request.headers.get("x-session-token")?.trim() ??
      url.searchParams.get("session_token")?.trim() ??
      null;

    if (!principal && !sessionToken) {
      throw new ApiError(401, "UNAUTHORIZED", "Authenticatie of geldig sessietoken vereist.");
    }

    const hold = await prisma.bookingHold.findUnique({
      where: { id: holdId },
      include: {
        suite: { include: { location: true } },
        booking: { select: { id: true, bookingNumber: true, status: true } },
      },
    });

    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", "Tijdslot-reservering niet gevonden.");
    }

    const isOwner = principal !== null && hold.userId === principal.userId;
    const isAdmin = hasAdminPermission(principal, ADMIN_MODERATION_ROLES);
    const isGuest =
      hold.userId === null &&
      verifySessionTokenHash(sessionToken, hold.sessionTokenHash);

    if (!isOwner && !isAdmin && !isGuest) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot dit gereserveerde tijdslot.");
    }

    const now = new Date();
    const isExpired = hold.status === "ACTIVE" && hold.expiresAtUtc.getTime() <= now.getTime();

    return {
      hold: {
        id: hold.id,
        status: isExpired ? "EXPIRED" : hold.status,
        suiteId: hold.suiteId,
        suiteName: hold.suite.name,
        locationId: hold.suite.locationId,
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
        remainingSeconds: Math.max(
          0,
          Math.floor((hold.expiresAtUtc.getTime() - now.getTime()) / 1000),
        ),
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
    const sessionToken = request.headers.get("x-session-token")?.trim() ?? null;

    if (!principal && !sessionToken) {
      throw new ApiError(401, "UNAUTHORIZED", "Authenticatie of geldig sessietoken vereist.");
    }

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
