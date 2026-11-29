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
  const principal = await getServerAuthPrincipal();

  if (!principal) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Card>
          <CardHeader>
            <h1 className="font-serif text-xl font-medium leading-snug tracking-[-0.016em] text-charcoal">
              Log in voor Mijn account
            </h1>
            <CardDescription>
              Bekijk je aankomende boekingen, annuleer indien nodig, plaats een geverifieerde
              beoordeling of beheer je privacy-instellingen.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/inloggen?next=/account">Inloggen</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/zoeken">Verder zoeken</Link>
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
