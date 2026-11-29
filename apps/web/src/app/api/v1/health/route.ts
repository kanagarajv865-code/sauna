import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { checkRedisHealth } from "@privesauna/booking-engine";
import { checkDatabaseHealth } from "@privesauna/db";
import { auditProductionReadiness, getSwitchoverStatus, parseEnv } from "@privesauna/shared";
import { buildRateLimitNextResponse, checkRequestRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const decision = await checkRequestRateLimit({
    request,
    scope: "health-check",
    limit: 120,
    windowMs: 60_000,
  });
  if (!decision.allowed) {
    return buildRateLimitNextResponse(decision);
  }

  const requestId = crypto.randomUUID();
  const env = parseEnv();
  const [db, redis] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(env.REDIS_URL),
  ]);
  const switchover = getSwitchoverStatus(env);
  const readiness = auditProductionReadiness(env);

  const healthy = db.connected && db.extensions.btree_gist && db.extensions.postgis;

  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      database: {
        connected: db.connected,
        extensions: db.extensions,
      },
      redis,
      switchover,
      productionReadiness: {
        ready: readiness.ready,
        errorCount: readiness.errors.length,
        warningCount: readiness.warnings.length,
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: {
        "x-request-id": requestId,
        "cache-control": "no-store, max-age=0",
      },
    },
  );
}
