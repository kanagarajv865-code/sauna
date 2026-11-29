import { getTranslations } from "next-intl/server";
import { ADMIN_AUDIT_ROLES, hasAdminPermission, isAdminRole } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";
import { AdminAuditClient } from "@/components/admin/admin-audit-client";

export const dynamic = "force-dynamic";

export default async function AdminAuditPage() {
  const [t, nav, principal] = await Promise.all([
    getTranslations("admin"),
    getTranslations("nav"),
    getServerAuthPrincipal(),
  ]);
  if (!principal || !hasAdminPermission(principal, ADMIN_AUDIT_ROLES)) {
    const isOtherAdmin = principal !== null && isAdminRole(principal.platformRole);
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <Badge tone="terracotta" className="w-fit">RBAC</Badge>
          <CardTitle className="pt-2">{t("accessDeniedTitle")}</CardTitle>
          <CardDescription>{t("accessDeniedBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href={isOtherAdmin ? "/admin" : "/inloggen"}>
              {isOtherAdmin ? t("navOverview") : nav("signIn")}
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return <AdminAuditClient />;
}
