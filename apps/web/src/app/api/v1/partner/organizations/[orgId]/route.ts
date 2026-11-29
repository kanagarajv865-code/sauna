import { getPartnerOrganizationForPrincipal } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ orgId: string }> },
) {
  return runApiHandler(async () => {
    const { orgId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    const organization = await getPartnerOrganizationForPrincipal(principal, orgId);
    if (!organization) {
      throw new ApiError(404, "NOT_FOUND", "Partnerorganisatie niet gevonden.");
    }
    return { organization };
  });
}
