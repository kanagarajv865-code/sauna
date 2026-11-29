import {
  processCalendarOutboxJob,
  replayDeadLetterOutboxJob,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { assertAdminAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  return runApiHandler(async () => {
    const { jobId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const admin = assertAdminAccess(principal);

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
