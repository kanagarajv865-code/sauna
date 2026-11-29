import { prisma } from "@privesauna/db";
import { assertAuthenticated } from "@privesauna/shared";
import {
  canCancelCustomerBooking,
  canRescheduleCustomerBooking,
  getRemainingCents,
} from "@/lib/account-helpers";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    const now = new Date();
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
      bookings: bookings.map((b) => {
        const snapshotType =
          b.cancellationPolicySnapshotJson &&
          typeof b.cancellationPolicySnapshotJson === "object" &&
          "type" in b.cancellationPolicySnapshotJson &&
          typeof b.cancellationPolicySnapshotJson.type === "string"
            ? b.cancellationPolicySnapshotJson.type
            : b.suite.location.cancellationPolicyType;

        return {
          id: b.id,
          bookingNumber: b.bookingNumber,
          status: b.status,
          locationId: b.locationId,
          locationSlug: b.suite.location.slug,
          locationName: b.suite.location.name,
          locationCity: b.suite.location.city,
          coverImageUrl: b.suite.coverImageUrl ?? b.suite.location.coverImageUrl ?? null,
          cancellationPolicyType: snapshotType,
          suiteId: b.suiteId,
          suiteName: b.suite.name,
          guestStartUtc: b.guestStartUtc.toISOString(),
          guestEndUtc: b.guestEndUtc.toISOString(),
          durationMins: b.durationMins,
          guestCount: b.guestCount,
          totalCents: b.totalCents,
          amountPaidCents: b.amountPaidCents,
          depositDueCents: b.depositDueCents,
          remainingCents: getRemainingCents(b.totalCents, b.amountPaidCents),
          canCancel: canCancelCustomerBooking(b.status, b.guestStartUtc, now),
          canReschedule: canRescheduleCustomerBooking(b.status, b.guestStartUtc, now),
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
        };
      }),
    };
  });
}
