import { getTranslations } from "next-intl/server";
import { checkDatabaseHealth, getAdminPlatformSummary } from "@privesauna/db";
import { ApiError, getSwitchoverStatus } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function AdminConsolePage() {
  const [t, nav, principal] = await Promise.all([
    getTranslations("admin"),
    getTranslations("nav"),
    getServerAuthPrincipal(),
  ]);

  let summary: Awaited<ReturnType<typeof getAdminPlatformSummary>> | null = null;
  let denied = false;

  try {
    summary = await getAdminPlatformSummary(principal);
  } catch (err) {
    if (err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) {
      denied = true;
    } else {
      throw err;
    }
  }

  if (denied || !summary || !principal) {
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

  const [dbHealth, switchover] = await Promise.all([
    checkDatabaseHealth(),
    Promise.resolve(getSwitchoverStatus()),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">{t("title")}</h1>
          <p className="mt-1 text-sm text-ink-muted">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="charcoal">{principal.platformRole}</Badge>
          <Badge tone={principal.mfaEnabled ? "sage" : "ochre"}>
            {principal.mfaEnabled ? t("mfaEnabled") : t("mfaPending")}
          </Badge>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Gebruikers</CardDescription>
            <CardTitle className="text-3xl">{summary.totals.users}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Partnerorganisaties</CardDescription>
            <CardTitle className="text-3xl">{summary.totals.partnerOrganizations}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Actieve partners</CardDescription>
            <CardTitle className="text-3xl">{summary.totals.activePartnerOrganizations}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("databaseHeading")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span>PostgreSQL</span>
              <Badge tone={dbHealth.connected ? "sage" : "terracotta"}>
                {dbHealth.connected ? "CONNECTED" : "OFFLINE"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>btree_gist (Phase 3 GiST)</span>
              <Badge tone={dbHealth.extensions.btree_gist ? "sage" : "terracotta"}>
                {dbHealth.extensions.btree_gist ? "INSTALLED" : "MISSING"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>postgis (Geo Search)</span>
              <Badge tone={dbHealth.extensions.postgis ? "sage" : "terracotta"}>
                {dbHealth.extensions.postgis ? "INSTALLED" : "MISSING"}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("switchoverHeading")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span>Database / Redis</span>
              <Badge tone="sand">
                {switchover.databaseMode} / {switchover.redisMode}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Payments</span>
              <Badge tone="sand">{switchover.paymentsProvider}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Email</span>
              <Badge tone="sand">{switchover.emailProvider}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Storage / Maps / Calendar</span>
              <Badge tone="sand">
                {switchover.storageProvider} / {switchover.mapsProvider} /{" "}
                {switchover.calendarProviderMode}
              </Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("auditHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {summary.recentAuditLogs.length === 0 ? (
            <p className="text-sm text-ink-muted">{t("emptyAudit")}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {summary.recentAuditLogs.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <span className="font-medium text-charcoal">{entry.action}</span>
                    <span className="ml-2 text-xs text-ink-muted">
                      ({entry.targetType}
                      {entry.targetId ? `:${entry.targetId}` : ""})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <Badge tone="sand">{entry.actorRole}</Badge>
                    <span>{entry.createdAt.toISOString()}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
