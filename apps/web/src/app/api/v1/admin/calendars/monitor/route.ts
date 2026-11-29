import { prisma } from "@privesauna/db";
import { ADMIN_MODERATION_ROLES } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAdminRouteAccess(principal, ADMIN_MODERATION_ROLES);

    const [
      unhealthyConnections,
      openConflicts,
      deadLetterJobs,
      recentSyncLogs,
      counts,
    ] = await Promise.all([
      prisma.calendarConnection.findMany({
        where: { healthStatus: { in: ["DEGRADED", "STALE", "DISCONNECTED"] } },
        orderBy: { updatedAt: "desc" },
        take: 100,
        include: {
          partnerOrg: { select: { id: true, tradeName: true } },
          suite: {
            select: {
              id: true,
              name: true,
              externalCalendarStalenessMins: true,
              location: { select: { id: true, name: true, city: true } },
            },
          },
        },
      }),
      prisma.bookingConflict.findMany({
        where: { status: "OPEN" },
        orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
        take: 100,
        include: {
          suite: { select: { id: true, name: true } },
          booking: {
            select: {
              id: true,
              bookingNumber: true,
              status: true,
              guestStartUtc: true,
              guestEndUtc: true,
            },
          },
        },
      }),
      prisma.calendarOutboxJob.findMany({
        where: { status: "DEAD_LETTER" },
        orderBy: { updatedAt: "desc" },
        take: 100,
        include: {
          booking: { select: { id: true, bookingNumber: true } },
          suite: { select: { id: true, name: true } },
        },
      }),
      prisma.calendarSyncLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      Promise.all([
        prisma.calendarConnection.count(),
        prisma.calendarConnection.count({ where: { healthStatus: "HEALTHY" } }),
        prisma.calendarConnection.count({ where: { healthStatus: "STALE" } }),
        prisma.calendarConnection.count({ where: { healthStatus: "DISCONNECTED" } }),
        prisma.bookingConflict.count({ where: { status: "OPEN" } }),
        prisma.calendarOutboxJob.count({ where: { status: "DEAD_LETTER" } }),
      ]),
    ]);

    return {
      metrics: {
        totalConnections: counts[0],
        healthyConnections: counts[1],
        staleConnections: counts[2],
        disconnectedConnections: counts[3],
        openConflicts: counts[4],
        deadLetterOutboxJobs: counts[5],
      },
      unhealthyConnections: unhealthyConnections.map((c) => ({
        id: c.id,
        provider: c.provider,
        accessMode: c.accessMode,
        healthStatus: c.healthStatus,
        consecutiveFailures: c.consecutiveFailures,
        lastSyncedAt: c.lastSyncedAt?.toISOString() ?? null,
        lastErrorCode: c.lastErrorCode,
        lastErrorMessage: c.lastErrorMessage,
        partnerOrg: c.partnerOrg,
        suite: c.suite,
      })),
      openConflicts,
      deadLetterJobs,
      recentSyncLogs,
    };
  });
}
