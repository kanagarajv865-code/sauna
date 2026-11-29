import { prisma } from "@privesauna/db";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { resolvePartnerOrgAccess } from "@/lib/partner-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const url = new URL(request.url);
    const membership = resolvePartnerOrgAccess(principal, url.searchParams.get("orgId"));
    const orgId = membership.partnerOrgId;

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);

    const [
      org,
      locations,
      upcomingBookings,
      revenue30d,
      openConflicts,
      calendarConnections,
      recentReviews,
    ] = await Promise.all([
      prisma.partnerOrganization.findUniqueOrThrow({
        where: { id: orgId },
        select: {
          id: true,
          slug: true,
          legalName: true,
          tradeName: true,
          status: true,
          payoutSchedule: true,
          kvkNumber: true,
          vatNumber: true,
          commissionOverrideBps: true,
        },
      }),
      prisma.location.findMany({
        where: { partnerOrgId: orgId },
        include: {
          suites: {
            select: {
              id: true,
              name: true,
              slug: true,
              status: true,
              basePriceCents: true,
              maxGuests: true,
              cleaningBufferMins: true,
            },
            orderBy: { name: "asc" },
          },
          _count: { select: { addonExtras: true, reviews: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.booking.findMany({
        where: {
          partnerOrgId: orgId,
          status: { in: ["CONFIRMED", "PENDING_PAYMENT"] },
          guestEndUtc: { gte: now },
        },
        include: {
          suite: { select: { name: true } },
          location: { select: { name: true, city: true } },
        },
        orderBy: { guestStartUtc: "asc" },
        take: 10,
      }),
      prisma.booking.aggregate({
        where: {
          partnerOrgId: orgId,
          status: { in: ["CONFIRMED", "COMPLETED"] },
          createdAt: { gte: thirtyDaysAgo },
        },
        _sum: { totalCents: true, amountPaidCents: true },
        _count: { id: true },
      }),
      prisma.bookingConflict.count({
        where: {
          suite: { location: { partnerOrgId: orgId } },
          status: "OPEN",
        },
      }),
      prisma.calendarConnection.findMany({
        where: { partnerOrgId: orgId },
        select: {
          id: true,
          suiteId: true,
          provider: true,
          healthStatus: true,
          lastSyncedAt: true,
          suite: { select: { name: true, externalCalendarStalenessMins: true } },
        },
      }),
      prisma.review.findMany({
        where: { location: { partnerOrgId: orgId }, status: "PUBLISHED" },
        include: {
          location: { select: { name: true } },
          customer: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);

    const unhealthyCalendars = calendarConnections.filter((c) => {
      if (c.healthStatus !== "HEALTHY" || !c.lastSyncedAt) return true;
      return (
        now.getTime() - c.lastSyncedAt.getTime() >
        c.suite.externalCalendarStalenessMins * 60_000
      );
    }).length;

    return {
      membership,
      organization: org,
      kpis: {
        grossRevenue30dCents: revenue30d._sum.totalCents ?? 0,
        paidRevenue30dCents: revenue30d._sum.amountPaidCents ?? 0,
        bookings30dCount: revenue30d._count.id,
        upcomingBookingsCount: upcomingBookings.length,
        openConflictsCount: openConflicts,
        connectedCalendarsCount: calendarConnections.length,
        unhealthyCalendarsCount: unhealthyCalendars,
        locationsCount: locations.length,
        suitesCount: locations.reduce((acc, loc) => acc + loc.suites.length, 0),
      },
      locations,
      upcomingBookings: upcomingBookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        status: b.status,
        customerName: b.customerName,
        suiteName: b.suite.name,
        locationName: b.location.name,
        guestStartUtc: b.guestStartUtc.toISOString(),
        guestEndUtc: b.guestEndUtc.toISOString(),
        guestCount: b.guestCount,
        totalCents: b.totalCents,
      })),
      recentReviews: recentReviews.map((r) => ({
        id: r.id,
        locationName: r.location.name,
        customerFirstName: r.customer.name.split(" ")[0] ?? "Gast",
        ratingOverall: r.ratingOverall,
        comment: r.comment,
        partnerReply: r.partnerReply,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });
}
