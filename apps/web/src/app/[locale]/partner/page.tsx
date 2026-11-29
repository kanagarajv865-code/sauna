import { getTranslations } from "next-intl/server";
import { listPartnerOrganizationsForPrincipal } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";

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

  if (denied || !organizations) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <Badge tone="terracotta" className="w-fit">RBAC</Badge>
          <CardTitle className="pt-2">{t("accessDeniedTitle")}</CardTitle>
          <CardDescription>{t("accessDeniedBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/inloggen">{nav("signIn")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="font-serif text-3xl text-charcoal">{t("title")}</h1>
        <p className="mt-1 text-sm text-ink-muted">{t("subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("activeOrgsHeading")}</CardTitle>
          <CardDescription>{t("tenantIsolationNotice")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {organizations.map((org) => (
            <div
              key={org.id}
              className="rounded-xl border border-border bg-surface/60 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-charcoal">{org.tradeName}</p>
                  <p className="text-xs text-ink-muted">{org.legalName}</p>
                </div>
                <Badge tone="sage">{org.status}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-ink-muted">
                <Badge tone="sand">{org.countryCode}</Badge>
                <Badge tone="bronze">{org.members[0]?.role ?? "STAFF"}</Badge>
                <Badge tone="sand">{org.payoutSchedule}</Badge>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("phaseRoadmapHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm text-charcoal-soft">
          <p>{t("phase3Note")}</p>
          <p>{t("phase4Note")}</p>
          <p>{t("phase5Note")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
