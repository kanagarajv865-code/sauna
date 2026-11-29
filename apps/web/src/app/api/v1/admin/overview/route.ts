import { checkDatabaseHealth, getAdminPlatformSummary } from "@privesauna/db";
import {
  ADMIN_PLATFORM_ROLES,
  assertAdminAccess,
  getSwitchoverStatus,
  isAdminMfaRequired,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const admin = assertAdminAccess(principal, {
      allowedRoles: ADMIN_PLATFORM_ROLES,
      requireMfa: isAdminMfaRequired(),
    });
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
