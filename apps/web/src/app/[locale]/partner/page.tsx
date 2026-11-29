import { getTranslations } from "next-intl/server";
import { listPartnerOrganizationsForPrincipal } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";
import { PartnerOverviewClient } from "@/components/partner/partner-overview-client";

export const dynamic = "force-dynamic";

export default async function PartnerDashboardPage() {
  const [t, nav, principal] = await Promise.all([
    getTranslations("partner"),
    getTranslations("nav"),
    getServerAuthPrincipal(),
  ]);

  let organizations: Awaited<ReturnType<typeof listPartnerOrganizationsForPrincipal>> | null = null;
  let denied = false;

  try {
    organizations = await listPartnerOrganizationsForPrincipal(principal);
  } catch (err) {
    if (err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) {
      denied = true;
    } else {
      throw err;
    }
  }

  if (denied || !organizations || organizations.length === 0) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <Badge tone="bronze" className="w-fit">Partnerportaal</Badge>
          <CardTitle className="pt-2">{t("accessDeniedTitle")}</CardTitle>
          <CardDescription>{t("accessDeniedBody")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          {principal ? (
            <Button asChild>
              <Link href="/partner/onboarding">Meld jouw privésauna aan als partner</Link>
            </Button>
          ) : (
            <Button asChild>
              <Link href="/inloggen?next=/partner">{nav("signIn")}</Link>
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <PartnerOverviewClient
      organizations={organizations.map((org) => ({
        id: org.id,
        tradeName: org.tradeName,
        legalName: org.legalName,
        status: org.status,
        role: org.members[0]?.role ?? "STAFF",
      }))}
    />
  );
}
