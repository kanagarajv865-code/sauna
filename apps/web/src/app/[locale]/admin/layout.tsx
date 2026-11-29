import { getTranslations } from "next-intl/server";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [brand, nav, admin, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("admin"),
    getServerAuthPrincipal(),
  ]);

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[260px_1fr]">
      <aside className="border-b border-border bg-charcoal text-canvas md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between border-b border-white/10 px-6">
          <Link href="/" className="font-serif text-xl text-canvas">
            {brand("name")}
          </Link>
          <Badge tone="bronze">{admin("surfaceLabel")}</Badge>
        </div>
        <nav className="space-y-1 p-4 text-sm">
          <Link
            href="/admin"
            className="block rounded-lg bg-white/10 px-3.5 py-2.5 font-medium text-canvas"
          >
            {admin("navOverview")}
          </Link>
          <span className="block rounded-lg px-3.5 py-2.5 text-canvas/60">
            {admin("navApprovals")}
          </span>
          <span className="block rounded-lg px-3.5 py-2.5 text-canvas/60">
            {admin("navPartners")}
          </span>
          <span className="block rounded-lg px-3.5 py-2.5 text-canvas/60">
            {admin("navIntegrations")}
          </span>
          <span className="block rounded-lg px-3.5 py-2.5 text-canvas/60">
            {admin("navAudit")}
          </span>
        </nav>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="flex h-20 items-center justify-between border-b border-border bg-canvas px-6">
          <Link href="/" className="text-xs font-medium text-ink-muted hover:text-charcoal">
            ← {nav("storefront")}
          </Link>
          <div className="flex items-center gap-3">
            <LocaleSwitcher />
            <Button asChild variant="outline" size="sm">
              <Link href="/inloggen">
                {principal ? principal.email : nav("signIn")}
              </Link>
            </Button>
          </div>
        </header>
        <main className="flex-1 p-6 md:p-10">{children}</main>
      </div>
    </div>
  );
}
