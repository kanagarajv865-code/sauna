import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { AccountDashboard } from "@/components/storefront/account-dashboard";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function CustomerAccountPage() {
  const principal = await getServerAuthPrincipal();

  if (!principal) {
    return (
      <div className="bg-canvas">
        <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6 sm:py-20">
          <Card className="overflow-hidden border-border bg-surface-elevated">
            <div className="border-b border-border bg-surface/65 px-6 py-7 sm:px-8">
              <Badge tone="bronze">EigenSauna · Mijn account</Badge>
              <h1 className="mt-3 font-serif text-3xl text-charcoal sm:text-4xl">
                Beheer je privé wellness in alle rust
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
                Log in om je aankomende en eerdere boekingen te bekijken, tijdsloten te
                verplaatsen of annuleren, vriendenkorting te delen en je AVG-privacyrechten te
                beheren.
              </p>
            </div>
            <CardHeader className="sr-only">
              <CardTitle>Log in voor Mijn account</CardTitle>
              <CardDescription>Toegang tot boekingen, vriendenkorting en privacy</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 p-6 sm:p-8">
              <ul className="grid gap-3 text-sm text-charcoal-soft sm:grid-cols-3">
                <li className="rounded-lg border border-border bg-surface/40 p-3.5">
                  <p className="font-medium text-charcoal">Boekingen &amp; facturen</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Direct verplaatsen, annuleren of btw-facturen downloaden.
                  </p>
                </li>
                <li className="rounded-lg border border-border bg-surface/40 p-3.5">
                  <p className="font-medium text-charcoal">Vriendenkorting</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Deel € 15 korting met vrienden en ontvang € 15 tegoed.
                  </p>
                </li>
                <li className="rounded-lg border border-border bg-surface/40 p-3.5">
                  <p className="font-medium text-charcoal">Privacy &amp; AVG</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Exporteer je gegevens of anonimiseer je account met één klik.
                  </p>
                </li>
              </ul>

              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild className="w-full sm:w-auto">
                  <Link href="/inloggen">Inloggen op Mijn account</Link>
                </Button>
                <Button asChild variant="outline" className="w-full sm:w-auto">
                  <Link href="/zoeken">Ontdek privé sauna&apos;s</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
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
