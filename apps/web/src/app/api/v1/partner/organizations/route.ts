import { listPartnerOrganizationsForPrincipal } from "@privesauna/db";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const organizations = await listPartnerOrganizationsForPrincipal(principal);
    return { organizations };
  });
}
