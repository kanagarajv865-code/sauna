import { AuthPanel } from "@/components/auth-panel";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  const principal = await getServerAuthPrincipal();

  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16 md:py-24">
      <AuthPanel initialPrincipal={principal} />
    </section>
  );
}
