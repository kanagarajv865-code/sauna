import { checkDatabaseHealth } from "@privesauna/db";
import { getSwitchoverStatus } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET() {
  return runApiHandler(async () => {
    const db = await checkDatabaseHealth();
    const switchover = getSwitchoverStatus();

    return {
      status: db.connected ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      database: {
        connected: db.connected,
        extensions: db.extensions,
      },
      switchover,
    };
  });
}
