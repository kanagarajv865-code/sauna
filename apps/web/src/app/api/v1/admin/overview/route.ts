import { checkDatabaseHealth, getAdminPlatformSummary } from "@privesauna/db";
import { getSwitchoverStatus } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const [summary, database] = await Promise.all([
      getAdminPlatformSummary(principal),
      checkDatabaseHealth(),
    ]);

    return {
      actor: {
        userId: principal!.userId,
        platformRole: principal!.platformRole,
        mfaEnabled: principal!.mfaEnabled,
      },
      summary,
      database,
      switchover: getSwitchoverStatus(),
    };
  });
}
