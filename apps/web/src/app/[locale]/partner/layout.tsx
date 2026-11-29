import { getTranslations } from "next-intl/server";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PortalNav } from "@/components/portal-nav";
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
    { href: "/partner", label: partner("navOverview"), exact: true },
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
        <div className="flex h-20 items-center justify-between gap-2 border-b border-border px-5">
          <Link href="/" className="min-w-0">
            <BrandMark name={brand("name")} size="sm" />
          </Link>
          <Badge tone="bronze">{partner("surfaceLabel")}</Badge>
        </div>
        <PortalNav items={navItems} tone="light" ariaLabel={partner("surfaceLabel")} />
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-30 flex h-20 items-center justify-between border-b border-border bg-canvas/95 px-6 backdrop-blur">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-charcoal"
          >
            <span aria-hidden="true">←</span>
            <span>{nav("storefront")}</span>
          </Link>
          <div className="flex items-center gap-3">
            <LocaleSwitcher ariaLabel={nav("languageLabel")} />
            <Button asChild variant="outline" size="sm">
              <Link href={principal ? "/account" : "/inloggen"}>
                {principal ? principal.email : nav("signIn")}
              </Link>
            </Button>
          </div>
        </header>
        <main id="main-content" className="flex-1 p-6 md:p-10">
          {children}
        </main>
      </div>
    </div>
  );
}
