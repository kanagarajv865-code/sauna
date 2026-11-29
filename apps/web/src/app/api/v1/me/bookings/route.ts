import { prisma } from "@privesauna/db";
import { assertAuthenticated } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    const bookings = await prisma.booking.findMany({
      where: { customerId: principal.userId },
      include: {
        suite: { include: { location: true } },
        payments: { orderBy: { createdAt: "desc" } },
        invoices: { orderBy: { issuedAt: "desc" } },
        review: { select: { id: true, ratingOverall: true, comment: true, createdAt: true } },
      },
      orderBy: { guestStartUtc: "desc" },
      take: 100,
    });

    return {
      bookings: bookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        status: b.status,
        locationId: b.locationId,
        locationSlug: b.suite.location.slug,
        locationName: b.suite.location.name,
        locationCity: b.suite.location.city,
        suiteId: b.suiteId,
        suiteName: b.suite.name,
        guestStartUtc: b.guestStartUtc.toISOString(),
        guestEndUtc: b.guestEndUtc.toISOString(),
        durationMins: b.durationMins,
        guestCount: b.guestCount,
        totalCents: b.totalCents,
        amountPaidCents: b.amountPaidCents,
        depositDueCents: b.depositDueCents,
        canCancel: b.status === "PENDING_PAYMENT" || b.status === "CONFIRMED",
        canReview: b.status === "COMPLETED" && b.review === null,
        review: b.review
          ? {
              id: b.review.id,
              ratingOverall: b.review.ratingOverall,
              comment: b.review.comment,
              createdAt: b.review.createdAt.toISOString(),
            }
          : null,
        invoices: b.invoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          totalCents: inv.totalCents,
        })),
        createdAt: b.createdAt.toISOString(),
      })),
    };
  });
}
