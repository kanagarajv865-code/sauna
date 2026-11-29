import type { Metadata } from "next";
import { CheckoutFunnel } from "@/components/storefront/checkout-funnel";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gegevens & overzicht",
  description: "Rond je privé sauna reservering veilig en zonder boekingskosten af bij EigenSauna.",
};

export default async function CheckoutHoldPage({
  params,
}: {
  params: Promise<{ holdId: string }>;
}) {
  const [{ holdId }, principal] = await Promise.all([params, getServerAuthPrincipal()]);

  return (
    <CheckoutFunnel
      holdId={holdId}
      initialUser={principal ? { name: principal.name, email: principal.email } : null}
    />
  );
}
