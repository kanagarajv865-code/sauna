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

  const navItems = [
    { href: "/partner", label: partner("navOverview") },
    { href: "/partner/locaties", label: partner("navSuites") },
    { href: "/partner/kalender", label: partner("navCalendars") },
    { href: "/partner/boekingen", label: partner("navBookings") },
    { href: "/partner/financien", label: partner("navPayouts") },
    { href: "/partner/team", label: partner("navTeam") },
    { href: "/partner/onboarding", label: partner("navOnboarding") },
  ];

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[260px_1fr]">
      <aside className="border-b border-border bg-surface md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between border-b border-border px-6">
          <Link href="/" className="font-serif text-xl text-charcoal">
            {brand("name")}
          </Link>
          <Badge tone="bronze">{partner("surfaceLabel")}</Badge>
        </div>
        <nav className="flex gap-1 overflow-x-auto p-3 text-sm md:block md:space-y-1 md:p-4">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap rounded-lg px-3.5 py-2.5 font-medium text-charcoal-soft transition-colors hover:bg-surface-elevated hover:text-charcoal md:block"
            >
              {item.label}
            </Link>
          ))}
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
