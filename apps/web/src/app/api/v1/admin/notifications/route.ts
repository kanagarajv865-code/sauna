import { z } from "zod";
import { prisma } from "@privesauna/db";
import { resendNotificationLog, sweepDueNotifications } from "@privesauna/notifications";
import { ADMIN_MODERATION_ROLES, ApiError } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("SWEEP") }),
  z.object({ action: z.literal("RESEND"), notificationId: z.string().min(1) }),
]);

export async function GET(request: Request) {
  return runApiHandler(async () => {
    assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_MODERATION_ROLES,
    );

    const [logs, counts] = await Promise.all([
      prisma.notificationLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      Promise.all([
        prisma.notificationLog.count(),
        prisma.notificationLog.count({ where: { status: "SENT" } }),
        prisma.notificationLog.count({ where: { status: "SUPPRESSED" } }),
        prisma.notificationLog.count({ where: { status: "PENDING" } }),
        prisma.notificationLog.count({ where: { status: "FAILED" } }),
      ]),
    ]);

    return {
      metrics: {
        total: counts[0],
        sent: counts[1],
        suppressed: counts[2],
        pending: counts[3],
        failed: counts[4],
      },
      logs: logs.map((l) => ({
        id: l.id,
        templateKey: l.templateKey,
        locale: l.locale,
        recipientEmail: l.recipientEmail,
        recipientName: l.recipientName,
        subject: l.subject,
        provider: l.provider,
        status: l.status,
        attempts: l.attempts,
        lastError: l.lastError,
        bookingId: l.bookingId,
        sentAt: l.sentAt?.toISOString() ?? null,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  });
}

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_MODERATION_ROLES,
    );

    await enforceRateLimit({
      request,
      scope: "admin-notifications-post",
      limit: 15,
      windowMs: 60_000,
      subjectKey: principal.userId,
    });

    const body: unknown = await request.json().catch(() => null);
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige notificatie-actie.");
    }

    if (parsed.data.action === "SWEEP") {
      const result = await sweepDueNotifications({ client: prisma });
      await prisma.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          action: "admin.notifications.sweep",
          targetType: "notification_log",
          metadataJson: { ...result },
        },
      });
      return { action: "SWEEP", result };
    }

    const updated = await resendNotificationLog(parsed.data.notificationId, prisma);
    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        action: "admin.notifications.resend",
        targetType: "notification_log",
        targetId: updated.id,
        metadataJson: { status: updated.status, attempts: updated.attempts },
      },
    });
    return {
      action: "RESEND",
      notification: {
        id: updated.id,
        templateKey: updated.templateKey,
        locale: updated.locale,
        recipientEmail: updated.recipientEmail,
        recipientName: updated.recipientName,
        subject: updated.subject,
        provider: updated.provider,
        status: updated.status,
        attempts: updated.attempts,
        lastError: updated.lastError,
        bookingId: updated.bookingId,
        sentAt: updated.sentAt?.toISOString() ?? null,
        createdAt: updated.createdAt.toISOString(),
      },
    };
  });
}
