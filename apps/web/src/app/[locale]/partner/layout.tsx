import { getTranslations } from "next-intl/server";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function PartnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [brand, nav, partner, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("partner"),
    getServerAuthPrincipal(),
  ]);

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[260px_1fr]">
      <aside className="border-b border-border bg-surface md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between border-b border-border px-6">
          <Link href="/" className="font-serif text-xl text-charcoal">
            {brand("name")}
          </Link>
          <Badge tone="bronze">{partner("surfaceLabel")}</Badge>
        </div>
        <nav className="space-y-1 p-4 text-sm">
          <Link
            href="/partner"
            className="block rounded-lg bg-surface-elevated px-3.5 py-2.5 font-medium text-charcoal shadow-sm"
          >
            {partner("navOverview")}
          </Link>
          <span className="block rounded-lg px-3.5 py-2.5 text-ink-muted">
            {partner("navSuites")}
          </span>
          <span className="block rounded-lg px-3.5 py-2.5 text-ink-muted">
            {partner("navCalendars")}
          </span>
          <span className="block rounded-lg px-3.5 py-2.5 text-ink-muted">
            {partner("navBookings")}
          </span>
          <span className="block rounded-lg px-3.5 py-2.5 text-ink-muted">
            {partner("navPayouts")}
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
