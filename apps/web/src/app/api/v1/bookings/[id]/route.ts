import crypto from "node:crypto";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  canAccessPartnerOrg,
  isAdminRole,
  parseEnv,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    const { id } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const url = new URL(request.url);
    const sessionToken =
      request.headers.get("x-session-token")?.trim() ??
      url.searchParams.get("session_token")?.trim() ??
      null;

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        suite: { include: { location: true } },
        hold: { select: { sessionTokenHash: true } },
        statusHistory: { orderBy: { createdAt: "asc" } },
        payments: { orderBy: { createdAt: "desc" } },
        refunds: { orderBy: { createdAt: "desc" } },
        invoices: { orderBy: { issuedAt: "desc" } },
        review: { select: { id: true, ratingOverall: true, createdAt: true } },
      },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const isOwner = principal !== null && booking.customerId === principal.userId;
    const isPartner =
      principal !== null && canAccessPartnerOrg(principal, booking.suite.location.partnerOrgId);
    const isAdmin = principal !== null && isAdminRole(principal.platformRole);
    const isGuest =
      booking.hold?.sessionTokenHash !== null &&
      booking.hold?.sessionTokenHash !== undefined &&
      sessionToken !== null &&
      hashSessionToken(sessionToken) === booking.hold.sessionTokenHash;

    if (!isOwner && !isPartner && !isAdmin && !isGuest) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze boeking.");
    }

    const env = parseEnv();

    return {
      paymentsProvider: env.PAYMENTS_PROVIDER,
      booking: {
        id: booking.id,
        bookingNumber: booking.bookingNumber,
        locationId: booking.locationId,
        locationSlug: booking.suite.location.slug,
        locationCity: booking.suite.location.city,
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
        depositDueCents: booking.depositDueCents,
        amountPaidCents: booking.amountPaidCents,
        cancellationPolicy: booking.cancellationPolicySnapshotJson,
        payments: booking.payments.map((p) => ({
          id: p.id,
          externalPaymentId: p.externalPaymentId,
          provider: p.provider,
          paymentType: p.paymentType,
          status: p.status,
          amountCents: p.amountCents,
          method: p.method,
          checkoutUrl: p.checkoutUrl,
          paidAt: p.paidAt?.toISOString() ?? null,
          createdAt: p.createdAt.toISOString(),
        })),
        refunds: booking.refunds.map((r) => ({
          id: r.id,
          amountCents: r.amountCents,
          status: r.status,
          reason: r.reason,
          processedAt: r.processedAt?.toISOString() ?? null,
        })),
        invoices: booking.invoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          totalCents: inv.totalCents,
          issuedAt: inv.issuedAt.toISOString(),
        })),
        hasReview: booking.review !== null,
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
