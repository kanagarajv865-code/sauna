import { prisma } from "@privesauna/db";
import { ADMIN_APPROVALS_READ_ROLES } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_APPROVALS_READ_ROLES,
    );

    const [locations, partners, reviews] = await Promise.all([
      prisma.location.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        include: {
          partnerOrg: {
            select: {
              id: true,
              tradeName: true,
              legalName: true,
              kvkNumber: true,
              vatNumber: true,
              status: true,
            },
          },
          suites: {
            select: { id: true, name: true, status: true, maxGuests: true },
          },
          _count: { select: { bookings: true, reviews: true } },
        },
        take: 100,
      }),
      prisma.partnerOrganization.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        include: {
          _count: { select: { locations: true, members: true, bookings: true } },
        },
        take: 100,
      }),
      prisma.review.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          location: { select: { id: true, name: true, city: true } },
          suite: { select: { id: true, name: true } },
          customer: { select: { id: true, name: true, email: true } },
          booking: { select: { bookingNumber: true } },
        },
        take: 60,
      }),
    ]);

    return {
      locations: locations.map((loc) => ({
        id: loc.id,
        slug: loc.slug,
        name: loc.name,
        city: loc.city,
        province: loc.province ?? "",
        status: loc.status,
        suiteCount: loc.suites.length,
        bookingCount: loc._count.bookings,
        reviewCount: loc._count.reviews,
        partnerOrg: loc.partnerOrg,
        createdAt: loc.createdAt.toISOString(),
      })),
      partners: partners.map((org) => ({
        id: org.id,
        tradeName: org.tradeName,
        legalName: org.legalName,
        kvkNumber: org.kvkNumber,
        vatNumber: org.vatNumber,
        status: org.status,
        commissionOverrideBps: org.commissionOverrideBps,
        locationCount: org._count.locations,
        memberCount: org._count.members,
        bookingCount: org._count.bookings,
        createdAt: org.createdAt.toISOString(),
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        status: r.status,
        ratingOverall: r.ratingOverall,
        comment: r.comment,
        partnerReply: r.partnerReply,
        bookingNumber: r.booking.bookingNumber,
        locationName: r.location.name,
        suiteName: r.suite.name,
        customerName: r.customer.name,
        customerEmail: r.customer.email,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });
}
