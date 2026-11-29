import { isAdminRole } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";
import { AdminFinanceClient } from "@/components/admin/admin-finance-client";

export const dynamic = "force-dynamic";

export default async function AdminFinancePage() {
  const principal = await getServerAuthPrincipal();
  if (!principal || !isAdminRole(principal.platformRole)) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <Badge tone="terracotta" className="w-fit">RBAC</Badge>
          <CardTitle className="pt-2">Beheerdersrechten vereist</CardTitle>
          <CardDescription>Log in met een beheerdersaccount om financiën te beheren.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild><Link href="/inloggen">Inloggen</Link></Button>
        </CardContent>
      </Card>
    );
  }
  return <AdminFinanceClient />;
}
