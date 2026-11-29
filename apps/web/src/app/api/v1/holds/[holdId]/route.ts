import { releaseBookingHold } from "@privesauna/booking-engine";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ holdId: string }> },
) {
  return runApiHandler(async () => {
    const { holdId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const sessionToken = request.headers.get("x-session-token")?.trim() ?? null;

    const result = await releaseBookingHold({
      holdId,
      actorUserId: principal?.userId ?? null,
      sessionToken,
    });

    return result;
  });
}
