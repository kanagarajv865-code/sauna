import { prisma } from "@privesauna/db";
import {
  addLocalDays,
  EUROPE_AMSTERDAM_TZ,
  localDateTimeToUtc,
  utcToLocalDateString,
} from "@privesauna/shared";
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
    const today = utcToLocalDateString(now, EUROPE_AMSTERDAM_TZ);
    const fromParam = url.searchParams.get("from");
    const daysParam = Number(url.searchParams.get("days") ?? "7");

    let fromDate = today;
    if (fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)) {
      try {
        localDateTimeToUtc(fromParam, "00:00", EUROPE_AMSTERDAM_TZ);
        fromDate = fromParam;
      } catch {
        fromDate = today;
      }
    }
    const numDays = Number.isFinite(daysParam) ? Math.min(Math.max(Math.round(daysParam), 1), 14) : 7;

    const startUtc = localDateTimeToUtc(fromDate, "00:00", EUROPE_AMSTERDAM_TZ);
    const endDate = addLocalDays(fromDate, numDays, EUROPE_AMSTERDAM_TZ);
    const endUtc = localDateTimeToUtc(endDate, "00:00", EUROPE_AMSTERDAM_TZ);

    const suites = await prisma.suite.findMany({
      where: { location: { partnerOrgId: orgId } },
      include: {
        location: { select: { id: true, name: true, city: true, status: true } },
        calendarConnections: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            provider: true,
            accessMode: true,
            externalCalendarName: true,
            externalAccountEmail: true,
            healthStatus: true,
            lastSyncedAt: true,
            lastErrorMessage: true,
            consecutiveFailures: true,
            applyBuffersToExternal: true,
          },
        },
      },
      orderBy: [{ location: { name: "asc" } }, { name: "asc" }],
    });

    const suiteIds = suites.map((s) => s.id);

    const [bookings, allocations, conflicts] = await Promise.all([
      prisma.booking.findMany({
        where: {
          partnerOrgId: orgId,
          suiteId: { in: suiteIds },
          status: { in: ["PENDING_PAYMENT", "CONFIRMED", "COMPLETED"] },
          effectiveStartUtc: { lt: endUtc },
          effectiveEndUtc: { gt: startUtc },
        },
        orderBy: { guestStartUtc: "asc" },
      }),
      prisma.resourceAllocation.findMany({
        where: {
          suiteId: { in: suiteIds },
          status: "ACTIVE",
          kind: { in: ["MANUAL_BLOCK", "EXTERNAL_BUSY", "HOLD"] },
          guestStartUtc: { lt: endUtc },
          guestEndUtc: { gt: startUtc },
          OR: [
            { kind: { not: "HOLD" } },
            { expiresAtUtc: { gt: now } },
            { expiresAtUtc: null },
          ],
        },
        include: {
          externalEvent: { select: { title: true } },
        },
        orderBy: { guestStartUtc: "asc" },
      }),
      prisma.bookingConflict.findMany({
        where: {
          suiteId: { in: suiteIds },
          status: "OPEN",
        },
        include: {
          suite: { select: { name: true } },
          booking: { select: { bookingNumber: true, customerName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
    ]);

    const nowMs = now.getTime();
    return {
      partnerOrgId: orgId,
      fromDate,
      numDays,
      suites: suites.map((s) => {
        const stalenessMs = s.externalCalendarStalenessMins * 60_000;
        return {
          id: s.id,
          name: s.name,
          status: s.status,
          cleaningBufferMins: s.cleaningBufferMins,
          prepBufferMins: s.prepBufferMins,
          stalenessThresholdMins: s.externalCalendarStalenessMins,
          hasOutboundIcalFeed: Boolean(s.outboundIcalTokenHash),
          locationId: s.location.id,
          locationName: s.location.name,
          locationCity: s.location.city,
          connections: s.calendarConnections.map((c) => ({
            ...c,
            lastSyncedAt: c.lastSyncedAt?.toISOString() ?? null,
            displaySyncedBadge:
              c.healthStatus === "HEALTHY" &&
              c.lastSyncedAt !== null &&
              nowMs - c.lastSyncedAt.getTime() <= stalenessMs,
          })),
        };
      }),
      events: [
        ...bookings.map((b) => ({
          id: b.id,
          kind: "BOOKING" as const,
          suiteId: b.suiteId,
          title: `${b.bookingNumber} · ${b.customerName}`,
          status: b.status,
          guestStartUtc: b.guestStartUtc.toISOString(),
          guestEndUtc: b.guestEndUtc.toISOString(),
          effectiveStartUtc: b.effectiveStartUtc.toISOString(),
          effectiveEndUtc: b.effectiveEndUtc.toISOString(),
          guestCount: b.guestCount,
          totalCents: b.totalCents,
        })),
        ...allocations.map((a) => ({
          id: a.id,
          kind: a.kind,
          suiteId: a.suiteId,
          title:
            a.kind === "MANUAL_BLOCK"
              ? `Handmatige blokkade${a.manualBlockReason ? `: ${a.manualBlockReason}` : ""}`
              : a.kind === "EXTERNAL_BUSY"
                ? a.externalEvent?.title
                  ? `Externe agenda: ${a.externalEvent.title}`
                  : "Externe agenda (bezet)"
                : "Tijdelijk vastgehouden (checkout)",
          status: a.status,
          guestStartUtc: a.guestStartUtc.toISOString(),
          guestEndUtc: a.guestEndUtc.toISOString(),
          effectiveStartUtc: a.guestStartUtc.toISOString(),
          effectiveEndUtc: a.guestEndUtc.toISOString(),
          guestCount: null,
          totalCents: null,
        })),
      ],
      conflicts: conflicts.map((c) => ({
        id: c.id,
        suiteId: c.suiteId,
        suiteName: c.suite.name,
        conflictType: c.conflictType,
        severity: c.severity,
        summary: c.summary,
        bookingNumber: c.booking?.bookingNumber ?? null,
        customerName: c.booking?.customerName ?? null,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  });
}
