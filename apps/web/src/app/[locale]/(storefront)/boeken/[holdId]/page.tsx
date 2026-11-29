import { CheckoutFunnel } from "@/components/storefront/checkout-funnel";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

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
