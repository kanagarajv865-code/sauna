import { checkDatabaseHealth, getAdminPlatformSummary } from "@privesauna/db";
import { assertAdminAccess, getSwitchoverStatus } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const admin = assertAdminAccess(principal);
    const [summary, database] = await Promise.all([
      getAdminPlatformSummary(admin),
      checkDatabaseHealth(),
    ]);

    return {
      actor: {
        userId: admin.userId,
        platformRole: admin.platformRole,
        mfaEnabled: admin.mfaEnabled,
      },
      summary,
      database,
      switchover: getSwitchoverStatus(),
    };
  });
}
