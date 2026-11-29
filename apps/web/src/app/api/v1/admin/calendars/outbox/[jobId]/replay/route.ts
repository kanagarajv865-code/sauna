import {
  processCalendarOutboxJob,
  replayDeadLetterOutboxJob,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { ADMIN_MODERATION_ROLES } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  return runApiHandler(async () => {
    const { jobId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const admin = assertAdminRouteAccess(principal, ADMIN_MODERATION_ROLES);

    await enforceRateLimit({
      request,
      scope: "admin-calendar-replay-post",
      limit: 20,
      windowMs: 60_000,
      subjectKey: admin.userId,
    });

    const reset = await replayDeadLetterOutboxJob({ jobId });
    const processed = await processCalendarOutboxJob({ jobId: reset.id });

    await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        actorRole: admin.platformRole,
        action: "ADMIN_REPLAY_CALENDAR_OUTBOX",
        targetType: "CalendarOutboxJob",
        targetId: jobId,
        metadataJson: {
          resultStatus: processed.status,
          syncedConnections: processed.syncedConnections,
          failedConnections: processed.failedConnections,
        },
      },
    });

    return { replayed: processed };
  });
}
