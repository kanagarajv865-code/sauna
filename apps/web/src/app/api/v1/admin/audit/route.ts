import { prisma } from "@privesauna/db";
import { ADMIN_AUDIT_ROLES } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_AUDIT_ROLES,
    );

    const url = new URL(request.url);
    const actionFilter = url.searchParams.get("action")?.trim() || undefined;
    const targetTypeFilter = url.searchParams.get("targetType")?.trim() || undefined;
    const limitParam = Number(url.searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 10), 250) : 100;

    const logs = await prisma.auditLog.findMany({
      where: {
        ...(actionFilter ? { action: { contains: actionFilter, mode: "insensitive" } } : {}),
        ...(targetTypeFilter ? { targetType: targetTypeFilter } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        actor: { select: { email: true, name: true } },
        partnerOrg: { select: { tradeName: true } },
      },
    });

    return {
      logs: logs.map((l) => ({
        id: l.id,
        action: l.action,
        actorRole: l.actorRole,
        actorEmail: l.actor?.email ?? null,
        actorName: l.actor?.name ?? null,
        partnerName: l.partnerOrg?.tradeName ?? null,
        targetType: l.targetType,
        targetId: l.targetId,
        metadataJson: l.metadataJson,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  });
}
