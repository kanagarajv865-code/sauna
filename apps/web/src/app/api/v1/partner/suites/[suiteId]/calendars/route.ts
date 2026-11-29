import { z } from "zod";
import {
  connectIcalCalendar,
  rotateSuiteOutboundIcalToken,
  syncInboundConnection,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  parseEnv,
  PARTNER_MANAGER_ROLES,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit, enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const connectIcalSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("connect_ical"),
    icalUrl: z.string().trim().min(8).max(2048),
    externalCalendarName: z.string().trim().max(120).optional(),
    applyBuffersToExternal: z.boolean().optional(),
    syncImmediately: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("rotate_outbound_ical_token"),
  }),
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    const { suiteId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const suite = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    assertPartnerOrgAccess(principal, suite.location.partnerOrgId);

    const connections = await prisma.calendarConnection.findMany({
      where: { suiteId: suite.id },
      orderBy: { createdAt: "desc" },
      include: {
        syncLogs: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
        _count: {
          select: {
            externalEvents: { where: { isDeleted: false, isBusy: true } },
            conflicts: { where: { status: "OPEN" } },
          },
        },
      },
    });

    const now = Date.now();
    const stalenessMs = suite.externalCalendarStalenessMins * 60_000;

    return {
      suiteId: suite.id,
      stalenessThresholdMins: suite.externalCalendarStalenessMins,
      hasOutboundIcalFeed: Boolean(suite.outboundIcalTokenHash),
      connections: connections.map((c) => {
        const isFresh =
          c.healthStatus === "HEALTHY" &&
          c.lastSyncedAt !== null &&
          now - c.lastSyncedAt.getTime() <= stalenessMs;

        return {
          id: c.id,
          provider: c.provider,
          accessMode: c.accessMode,
          accessModeLabel:
            c.accessMode === "READ_ONLY"
              ? "Alleen-lezen (import)"
              : "Tweerichtingssynchronisatie",
          externalCalendarId: c.externalCalendarId,
          externalCalendarName: c.externalCalendarName,
          externalAccountEmail: c.externalAccountEmail,
          applyBuffersToExternal: c.applyBuffersToExternal,
          healthStatus: c.healthStatus,
          // Never report "Gesynchroniseerd" unless HEALTHY and within staleness threshold
          displaySyncedBadge: isFresh,
          consecutiveFailures: c.consecutiveFailures,
          lastSyncedAt: c.lastSyncedAt?.toISOString() ?? null,
          lastAttemptedSyncAt: c.lastAttemptedSyncAt?.toISOString() ?? null,
          webhookExpiresAt: c.webhookExpiresAt?.toISOString() ?? null,
          lastErrorCode: c.lastErrorCode,
          lastErrorMessage: c.lastErrorMessage,
          activeExternalEventCount: c._count.externalEvents,
          openConflictCount: c._count.conflicts,
          recentSyncLogs: c.syncLogs.map((log) => ({
            id: log.id,
            direction: log.direction,
            status: log.status,
            eventsImported: log.eventsImported,
            eventsUpdated: log.eventsUpdated,
            eventsDeleted: log.eventsDeleted,
            conflictsDetected: log.conflictsDetected,
            durationMs: log.durationMs,
            errorCode: log.errorCode,
            errorMessage: log.errorMessage,
            createdAt: log.createdAt.toISOString(),
          })),
        };
      }),
    };
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "partner-calendar-connect",
      limit: 20,
      windowMs: 60_000,
    });

    const { suiteId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const suite = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    const membership = assertPartnerOrgAccess(
      principal,
      suite.location.partnerOrgId,
      PARTNER_MANAGER_ROLES,
    );
    await enforceRateLimits([
      {
        request,
        scope: "partner-calendar-connect-ip",
        limit: 15,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-calendar-connect-user",
        limit: 10,
        windowMs: 60_000,
        subjectKey: principal!.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = connectIcalSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige agenda-koppeling aanvraag.", {
        issues: parsed.error.issues,
      });
    }

    if (parsed.data.action === "rotate_outbound_ical_token") {
      const feed = await rotateSuiteOutboundIcalToken({
        suiteId: suite.id,
        partnerOrgId: membership.partnerOrgId,
      });
      const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
      const feedUrl = `${baseUrl}${feed.feedPath}`;
      return {
        feedUrl,
        outboundIcalFeed: {
          ...feed,
          feedUrl,
        },
        disclaimer:
          "Externe agenda-apps verversen .ics-feeds vaak met vertraging (15 min tot enkele uren). Gebruik voor realtime tweerichtingssynchronisatie Google Calendar of Microsoft 365.",
      };
    }

    const connection = await connectIcalCalendar({
      partnerOrgId: membership.partnerOrgId,
      suiteId: suite.id,
      icalUrl: parsed.data.icalUrl,
      externalCalendarName: parsed.data.externalCalendarName,
      applyBuffersToExternal: parsed.data.applyBuffersToExternal,
    });

    const initialSync =
      parsed.data.syncImmediately !== false
        ? await syncInboundConnection({ connectionId: connection.id })
        : null;

    return {
      connection: {
        id: connection.id,
        provider: connection.provider,
        accessMode: connection.accessMode,
        externalCalendarName: connection.externalCalendarName,
        healthStatus: initialSync?.healthStatus ?? connection.healthStatus,
      },
      initialSync,
    };
  }, 201);
}
