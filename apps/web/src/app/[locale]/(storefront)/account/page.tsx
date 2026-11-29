import { getTranslations } from "next-intl/server";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { AccountDashboard } from "@/components/storefront/account-dashboard";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function CustomerAccountPage() {
  const [principal, t] = await Promise.all([
    getServerAuthPrincipal(),
    getTranslations("account"),
  ]);

  if (!principal) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Card>
          <CardHeader>
            <h1 className="font-serif text-xl font-medium leading-snug tracking-[-0.016em] text-charcoal">
              {t("signInTitle")}
            </h1>
            <CardDescription>{t("signInBody")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/inloggen?next=/account">{t("signInCta")}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/zoeken">{t("keepSearching")}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <AccountDashboard
      user={{
        name: principal.name,
        email: principal.email,
        platformRole: principal.platformRole,
      }}
    />
  );
}
