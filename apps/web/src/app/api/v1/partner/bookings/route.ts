import { prisma, type BookingStatus } from "@privesauna/db";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { resolvePartnerOrgAccess } from "@/lib/partner-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const url = new URL(request.url);
    const membership = resolvePartnerOrgAccess(principal, url.searchParams.get("orgId"));
    const statusParam = url.searchParams.get("status")?.trim();

    const [bookings, reviews] = await Promise.all([
      prisma.booking.findMany({
        where: {
          partnerOrgId: membership.partnerOrgId,
          ...(statusParam && statusParam !== "ALL"
            ? { status: statusParam as BookingStatus }
            : {}),
        },
        include: {
          suite: { select: { id: true, name: true } },
          location: { select: { id: true, name: true, city: true } },
          invoices: { select: { id: true, invoiceNumber: true, invoiceType: true } },
        },
        orderBy: { guestStartUtc: "desc" },
        take: 150,
      }),
      prisma.review.findMany({
        where: { location: { partnerOrgId: membership.partnerOrgId } },
        include: {
          location: { select: { name: true } },
          suite: { select: { name: true } },
          customer: { select: { name: true } },
          booking: { select: { bookingNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);

    return {
      partnerOrgId: membership.partnerOrgId,
      bookings: bookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        status: b.status,
        locationName: b.location.name,
        locationCity: b.location.city,
        suiteName: b.suite.name,
        customerName: b.customerName,
        customerEmail: b.customerEmail,
        customerPhone: b.customerPhone,
        guestStartUtc: b.guestStartUtc.toISOString(),
        guestEndUtc: b.guestEndUtc.toISOString(),
        durationMins: b.durationMins,
        guestCount: b.guestCount,
        totalCents: b.totalCents,
        amountPaidCents: b.amountPaidCents,
        notes: null,
        invoices: b.invoices,
        createdAt: b.createdAt.toISOString(),
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        bookingNumber: r.booking.bookingNumber,
        locationName: r.location.name,
        suiteName: r.suite.name,
        customerFirstName: r.customer.name.split(" ")[0] ?? "Gast",
        ratingOverall: r.ratingOverall,
        comment: r.comment,
        partnerReply: r.partnerReply,
        partnerRepliedAt: r.partnerRepliedAt?.toISOString() ?? null,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });
}
