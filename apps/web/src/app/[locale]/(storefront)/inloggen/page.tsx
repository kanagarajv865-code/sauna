import { AuthPanel } from "@/components/auth-panel";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  const principal = await getServerAuthPrincipal();

  return (
    <section className="mx-auto max-w-6xl px-6 py-16 md:py-24">
      <AuthPanel initialPrincipal={principal} />
    </section>
  );
}
