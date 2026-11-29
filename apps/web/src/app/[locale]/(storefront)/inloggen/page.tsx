import type { Metadata } from "next";
import { AuthPanel } from "@/components/auth-panel";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Inloggen — EigenSauna",
  robots: { index: false, follow: false },
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [principal, sp] = await Promise.all([getServerAuthPrincipal(), searchParams]);
  const nextPath = typeof sp.next === "string" ? sp.next : null;

  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16 md:py-24">
      <AuthPanel initialPrincipal={principal} nextPath={nextPath} />
    </section>
  );
}
