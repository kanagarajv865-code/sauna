import { syncInboundConnection } from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { ApiError, assertPartnerOrgAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "partner-calendar-sync",
      limit: 20,
      windowMs: 60_000,
    });

    const { connectionId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);

    const conn = await prisma.calendarConnection.findUnique({
      where: { id: connectionId },
    });
    if (!conn) {
      throw new ApiError(404, "NOT_FOUND", "Agenda-koppeling niet gevonden.");
    }

    assertPartnerOrgAccess(principal, conn.partnerOrgId);

    const url = new URL(request.url);
    const forceFullReconcile = url.searchParams.get("full") === "true";

    const summary = await syncInboundConnection({
      connectionId: conn.id,
      forceFullReconcile,
    });

    return { sync: summary };
  });
}
