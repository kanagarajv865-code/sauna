import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getServerAuthPrincipal } from "@/lib/rbac";
import { PartnerOnboardingClient } from "@/components/partner/partner-onboarding-client";

export const dynamic = "force-dynamic";

export default async function PartnerOnboardingPage() {
  const principal = await getServerAuthPrincipal();

  if (!principal) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CardTitle>Log eerst in om je aan te melden</CardTitle>
          <CardDescription>
            Maak eerst een EigenSauna-account aan of log in om je wellnesslocatie te registreren.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/inloggen?next=/partner/onboarding">Inloggen of account aanmaken</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return <PartnerOnboardingClient />;
}
