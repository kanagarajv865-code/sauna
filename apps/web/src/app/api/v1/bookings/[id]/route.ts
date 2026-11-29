import { prisma } from "@privesauna/db";
import { ApiError, parseEnv } from "@privesauna/shared";
import {
  assertBookingRouteAccess,
  assertSessionOrAuth,
  extractSessionToken,
  getServerAuthPrincipal,
  runApiHandler,
} from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "bookings-get",
      limit: 60,
      windowMs: 60_000,
    });

    const { id } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const sessionToken = extractSessionToken(request, { allowQueryParam: true });
    assertSessionOrAuth(principal, sessionToken);

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        suite: { include: { location: true } },
        hold: { select: { sessionTokenHash: true, status: true, expiresAtUtc: true } },
        statusHistory: { orderBy: { createdAt: "asc" } },
        payments: { orderBy: { createdAt: "desc" } },
        refunds: { orderBy: { createdAt: "desc" } },
        invoices: { orderBy: { issuedAt: "desc" } },
        review: { select: { id: true, ratingOverall: true, createdAt: true } },
        discountRedemption: {
          select: {
            kind: true,
            code: true,
            discountCents: true,
            restoredCents: true,
            status: true,
          },
        },
      },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    assertBookingRouteAccess(principal, booking, sessionToken);

    const env = parseEnv();
    const now = new Date();
    const holdExpired =
      booking.status === "PENDING_PAYMENT" &&
      booking.hold !== null &&
      (booking.hold.status !== "ACTIVE" || booking.hold.expiresAtUtc.getTime() <= now.getTime());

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
        holdExpired,
        holdExpiresAtUtc: booking.hold?.expiresAtUtc.toISOString() ?? null,
        currency: "EUR",
        subtotalCents: booking.subtotalCents,
        extrasCents: booking.extrasCents,
        discountCents: booking.discountCents,
        appliedDiscount: booking.discountRedemption
          ? {
              kind: booking.discountRedemption.kind,
              code: booking.discountRedemption.code,
              discountCents: booking.discountRedemption.discountCents,
              restoredCents: booking.discountRedemption.restoredCents,
              status: booking.discountRedemption.status,
            }
          : null,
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
