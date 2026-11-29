import {
  createCalendarAdapter,
  decryptCalendarConnection,
  syncInboundConnection,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const channelId = request.headers.get("x-goog-channel-id");
    const resourceState = request.headers.get("x-goog-resource-state");

    await enforceRateLimits([
      {
        request,
        scope: "webhook-google-cal-ip",
        limit: 120,
        windowMs: 60_000,
      },
      ...(channelId
        ? [
            {
              request,
              scope: "webhook-google-cal-channel",
              limit: 20,
              windowMs: 60_000,
              subjectKey: channelId.slice(0, 128),
            },
          ]
        : []),
    ]);

    if (!channelId) {
      throw new ApiError(400, "INVALID_WEBHOOK", "Ontbrekende x-goog-channel-id header.");
    }

    const conn = await prisma.calendarConnection.findUnique({
      where: { webhookChannelId: channelId },
      include: { suite: { include: { location: true } } },
    });

    if (!conn || conn.provider !== "GOOGLE") {
      throw new ApiError(404, "NOT_FOUND", "Onbekend Google webhook kanaal.");
    }

    const adapter = createCalendarAdapter("GOOGLE");
    const decrypted = decryptCalendarConnection(conn, conn.suite.location.timezone);
    const rawBody = await request.text();

    if (adapter.verifyWebhookRequest && !adapter.verifyWebhookRequest(request.headers, rawBody, decrypted)) {
      throw new ApiError(401, "UNAUTHORIZED", "Ongeldige Google webhook handtekening.");
    }

    // Google sends an initial `sync` ping immediately after watch registration
    if (resourceState === "sync") {
      return { acknowledged: true, resourceState: "sync" };
    }

    const sync = await syncInboundConnection({
      connectionId: conn.id,
      adapter,
    });

    return {
      acknowledged: true,
      resourceState: resourceState ?? "exists",
      sync,
    };
  });
}
