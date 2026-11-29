import { NextResponse } from "next/server";
import {
  createCalendarAdapter,
  decryptCalendarConnection,
  syncInboundConnection,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // Microsoft Graph subscription handshake sends `?validationToken=...` and expects plain-text echo
  const url = new URL(request.url);
  const validationToken = url.searchParams.get("validationToken");
  if (validationToken) {
    return new NextResponse(validationToken, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }

  return runApiHandler(async () => {
    const rawBody = await request.text();
    let payload: { value?: Array<{ subscriptionId?: string; clientState?: string }> };
    try {
      payload = JSON.parse(rawBody) as {
        value?: Array<{ subscriptionId?: string; clientState?: string }>;
      };
    } catch {
      throw new ApiError(400, "INVALID_WEBHOOK", "Ongeldige Microsoft Graph webhook JSON.");
    }

    const notifications = payload.value ?? [];
    if (notifications.length === 0) {
      return { acknowledged: true, syncedConnectionIds: [] };
    }

    const adapter = createCalendarAdapter("MICROSOFT");
    const verifiedConnections: Array<{ id: string }> = [];
    const seen = new Set<string>();

    // Verify every matching subscription in the batch before triggering any syncs
    // so a tampered item cannot cause partial side effects before 401 is returned.
    for (const item of notifications) {
      if (!item.subscriptionId || seen.has(item.subscriptionId)) continue;
      seen.add(item.subscriptionId);

      const conn = await prisma.calendarConnection.findUnique({
        where: { webhookChannelId: item.subscriptionId },
        include: { suite: { include: { location: true } } },
      });

      if (!conn || conn.provider !== "MICROSOFT") {
        continue;
      }

      const decrypted = decryptCalendarConnection(conn, conn.suite.location.timezone);
      if (
        adapter.verifyWebhookRequest &&
        !adapter.verifyWebhookRequest(request.headers, rawBody, decrypted)
      ) {
        throw new ApiError(401, "UNAUTHORIZED", "Ongeldige Microsoft clientState.");
      }

      verifiedConnections.push({ id: conn.id });
    }

    const syncedConnectionIds: string[] = [];
    for (const conn of verifiedConnections) {
      await syncInboundConnection({
        connectionId: conn.id,
        adapter,
      });
      syncedConnectionIds.push(conn.id);
    }

    return {
      acknowledged: true,
      syncedConnectionIds,
    };
  });
}
