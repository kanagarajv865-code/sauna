import { prisma } from "@privesauna/db";
import { ADMIN_FINANCE_ROLES } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_FINANCE_ROLES,
    );

    const [rules, payouts, partners, recentBookings, unsettledAgg] = await Promise.all([
      prisma.commissionRule.findMany({
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
        include: {
          partnerOrg: { select: { id: true, tradeName: true } },
        },
        take: 50,
      }),
      prisma.partnerPayout.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          partnerOrg: { select: { id: true, tradeName: true } },
          _count: { select: { lineItems: true } },
        },
        take: 50,
      }),
      prisma.partnerOrganization.findMany({
        select: { id: true, tradeName: true },
        orderBy: { tradeName: "asc" },
      }),
      prisma.booking.findMany({
        where: {
          OR: [
            { amountPaidCents: { gt: 0 } },
            { payments: { some: { status: "PAID" } } },
            { refunds: { some: {} } },
          ],
        },
        orderBy: { createdAt: "desc" },
        include: {
          location: { select: { name: true } },
          suite: { select: { name: true } },
          payments: { where: { status: "PAID" }, select: { amountCents: true } },
          refunds: { select: { id: true, amountCents: true, status: true } },
        },
        take: 30,
      }),
      prisma.payoutLineItem.aggregate({
        where: { payoutId: null },
        _sum: { grossCents: true, commissionCents: true, refundCents: true, netCents: true },
        _count: { id: true },
      }),
    ]);

    return {
      summary: {
        unsettledCount: unsettledAgg._count.id,
        unsettledGrossCents: unsettledAgg._sum.grossCents ?? 0,
        unsettledCommissionCents: unsettledAgg._sum.commissionCents ?? 0,
        unsettledNetCents: unsettledAgg._sum.netCents ?? 0,
      },
      partners,
      commissionRules: rules.map((r) => ({
        id: r.id,
        scope: r.scope,
        partnerOrgId: r.partnerOrgId,
        partnerName: r.partnerOrg?.tradeName ?? null,
        locationId: r.locationId,
        commissionBps: r.commissionBps,
        effectiveFrom: r.effectiveFrom.toISOString(),
        effectiveTo: r.effectiveTo?.toISOString() ?? null,
      })),
      payouts: payouts.map((p) => ({
        id: p.id,
        partnerOrgId: p.partnerOrgId,
        partnerName: p.partnerOrg.tradeName,
        periodStart: p.periodStart.toISOString(),
        periodEnd: p.periodEnd.toISOString(),
        status: p.status,
        grossCents: p.grossCents,
        commissionCents: p.commissionCents,
        refundCents: p.refundCents,
        netCents: p.netCents,
        sepaReference: p.sepaReference,
        paidAt: p.paidAt?.toISOString() ?? null,
        lineItemCount: p._count.lineItems,
      })),
      recentPaidBookings: recentBookings.map((b) => {
        const refundedCents = b.refunds
          .filter((r) => r.status !== "FAILED")
          .reduce((acc, r) => acc + r.amountCents, 0);
        const paidPaymentsCents = b.payments.reduce((acc, p) => acc + p.amountCents, 0);
        const grossPaidCents = Math.max(b.amountPaidCents + refundedCents, paidPaymentsCents);
        const refundableRemainingCents = Math.max(
          0,
          Math.min(b.amountPaidCents, paidPaymentsCents > 0 ? paidPaymentsCents - refundedCents : b.amountPaidCents),
        );
        return {
          id: b.id,
          bookingNumber: b.bookingNumber,
          status: b.status,
          customerName: b.customerName,
          locationName: b.location.name,
          suiteName: b.suite.name,
          grossPaidCents,
          amountPaidCents: b.amountPaidCents,
          refundedCents,
          refundableRemainingCents,
          createdAt: b.createdAt.toISOString(),
        };
      }),
    };
  });
}
