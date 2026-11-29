import { prisma } from "@privesauna/db";
import { resolveCommissionBps } from "@privesauna/payments";
import { PARTNER_MANAGER_ROLES } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { resolvePartnerOrgAccess } from "@/lib/partner-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const url = new URL(request.url);
    const membership = resolvePartnerOrgAccess(
      principal,
      url.searchParams.get("orgId"),
      PARTNER_MANAGER_ROLES,
    );
    const orgId = membership.partnerOrgId;

    const [org, commissionRules, payouts, unsettledItems, invoices, paidTotals] =
      await Promise.all([
        prisma.partnerOrganization.findUniqueOrThrow({
          where: { id: orgId },
          select: {
            id: true,
            tradeName: true,
            payoutSchedule: true,
            accountHolderName: true,
            ibanEnc: true,
            commissionOverrideBps: true,
          },
        }),
        prisma.commissionRule.findMany({
          where: { OR: [{ scope: "GLOBAL" }, { partnerOrgId: orgId }] },
        }),
        prisma.partnerPayout.findMany({
          where: { partnerOrgId: orgId },
          include: { _count: { select: { lineItems: true } } },
          orderBy: { periodEnd: "desc" },
          take: 50,
        }),
        prisma.payoutLineItem.aggregate({
          where: { partnerOrgId: orgId, payoutId: null },
          _sum: { grossCents: true, commissionCents: true, refundCents: true, netCents: true },
          _count: { id: true },
        }),
        prisma.invoice.findMany({
          where: {
            OR: [{ partnerOrgId: orgId }, { booking: { partnerOrgId: orgId } }],
          },
          include: {
            booking: { select: { bookingNumber: true } },
          },
          orderBy: { issuedAt: "desc" },
          take: 100,
        }),
        prisma.booking.aggregate({
          where: {
            partnerOrgId: orgId,
            status: { in: ["CONFIRMED", "COMPLETED"] },
          },
          _sum: { totalCents: true, amountPaidCents: true },
          _count: { id: true },
        }),
      ]);

    const effectiveCommissionBps = resolveCommissionBps({
      rules: commissionRules,
      partnerOrgId: orgId,
      locationId: "",
      partnerOverrideBps: org.commissionOverrideBps,
      at: new Date(),
    });

    return {
      partnerOrgId: orgId,
      organization: {
        id: org.id,
        tradeName: org.tradeName,
        payoutSchedule: org.payoutSchedule,
        accountHolderName: org.accountHolderName,
        hasIbanConfigured: Boolean(org.ibanEnc),
        effectiveCommissionBps,
      },
      summary: {
        totalBookingsCount: paidTotals._count.id,
        totalGrossCents: paidTotals._sum.totalCents ?? 0,
        totalPaidCents: paidTotals._sum.amountPaidCents ?? 0,
        unsettledItemsCount: unsettledItems._count.id,
        unsettledGrossCents: unsettledItems._sum.grossCents ?? 0,
        unsettledCommissionCents: unsettledItems._sum.commissionCents ?? 0,
        unsettledRefundCents: unsettledItems._sum.refundCents ?? 0,
        unsettledNetCents: unsettledItems._sum.netCents ?? 0,
      },
      payouts: payouts.map((p) => ({
        id: p.id,
        periodStart: p.periodStart.toISOString(),
        periodEnd: p.periodEnd.toISOString(),
        status: p.status,
        grossCents: p.grossCents,
        commissionCents: p.commissionCents,
        refundCents: p.refundCents,
        netCents: p.netCents,
        sepaReference: p.sepaReference,
        lineItemsCount: p._count.lineItems,
        paidAt: p.paidAt?.toISOString() ?? null,
      })),
      invoices: invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceType: inv.invoiceType,
        bookingNumber: inv.booking?.bookingNumber ?? null,
        subtotalCents: inv.subtotalCents,
        vatCents: inv.vatCents,
        totalCents: inv.totalCents,
        issuedAt: inv.issuedAt.toISOString(),
      })),
    };
  });
}
