import { isAdminRole } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";
import { AdminIntegrationsClient } from "@/components/admin/admin-integrations-client";

export const dynamic = "force-dynamic";

export default async function AdminIntegrationsPage() {
  const principal = await getServerAuthPrincipal();
  if (!principal || !isAdminRole(principal.platformRole)) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <Badge tone="terracotta" className="w-fit">RBAC</Badge>
          <CardTitle className="pt-2">Beheerdersrechten vereist</CardTitle>
          <CardDescription>Log in met een beheerdersaccount om integraties te monitoren.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild><Link href="/inloggen">Inloggen</Link></Button>
        </CardContent>
      </Card>
    );
  }
  return <AdminIntegrationsClient />;
}
