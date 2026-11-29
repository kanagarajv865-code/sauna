import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { parseEnv } from "@privesauna/shared";
import { Badge, Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PortalNav, type PortalNavItem } from "@/components/portal-nav";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function PartnerLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }

  const [brand, nav, partner, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("partner"),
    getServerAuthPrincipal(),
  ]);

  const demoMode = parseEnv().DEMO_MODE;

  const navItems: readonly PortalNavItem[] = [
    { href: "/partner", label: partner("navOverview"), exact: true, icon: "overview" },
    { href: "/partner/locaties", label: partner("navSuites"), icon: "suites" },
    { href: "/partner/kalender", label: partner("navCalendars"), icon: "calendar" },
    { href: "/partner/boekingen", label: partner("navBookings"), icon: "bookings" },
    { href: "/partner/financien", label: partner("navPayouts"), icon: "finance" },
    { href: "/partner/team", label: partner("navTeam"), icon: "team" },
    { href: "/partner/onboarding", label: partner("navOnboarding"), icon: "onboarding" },
  ];

  const initials =
    principal?.name
      ?.trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "ES";

  return (
    <div className="min-h-screen bg-canvas md:grid md:grid-cols-[268px_1fr]">
      <aside className="ps-band-atmosphere flex flex-col border-b border-border md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
        <div className="flex h-20 items-center justify-between gap-2 border-b border-border/90 px-5">
          <Link href="/" className="min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze">
            <BrandMark name={brand("name")} size="sm" />
          </Link>
          <Badge tone="bronze">{partner("surfaceLabel")}</Badge>
        </div>

        <div className="flex-1 overflow-y-auto">
          <PortalNav items={navItems} tone="light" ariaLabel={partner("surfaceLabel")} />
        </div>

        <div className="hidden border-t border-border/80 p-4 md:block">
          {demoMode ? (
            <div className="rounded-xl border border-bronze/35 bg-bronze-soft/55 px-3.5 py-2.5 text-[11px] leading-snug text-charcoal-soft">
              <p className="font-semibold text-bronze-ink">Demomodus actief</p>
              <p className="mt-0.5 text-ink-muted">
                Gesimuleerde betalingen &amp; agenda-sync. Er worden geen echte transacties uitgevoerd.
              </p>
            </div>
          ) : (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              EigenSauna Operator Studio · Live suite-beheer in tijdzone Amsterdam (CET/CEST).
            </p>
          )}
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col">
        <header className="ps-glass-header sticky top-0 z-30 flex h-20 items-center justify-between gap-3 border-b border-border/90 px-4 sm:px-6 lg:px-10">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-charcoal-soft transition-colors hover:border-border-strong hover:text-charcoal"
            >
              <span aria-hidden="true">←</span>
              <span>{nav("storefront")}</span>
            </Link>
            {demoMode ? (
              <Badge tone="bronze" className="hidden sm:inline-flex md:hidden">
                Demomodus
              </Badge>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <LocaleSwitcher ariaLabel={nav("languageLabel")} />
            <Button asChild variant="outline" size="sm">
              <Link href={principal ? "/account" : "/inloggen"} className="gap-2">
                {principal ? (
                  <>
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-bronze-soft text-[10px] font-semibold text-bronze-ink"
                      aria-hidden="true"
                    >
                      {initials}
                    </span>
                    <span className="max-w-[160px] truncate">{principal.name || principal.email}</span>
                  </>
                ) : (
                  nav("signIn")
                )}
              </Link>
            </Button>
          </div>
        </header>
        <main id="main-content" className="flex-1 px-4 py-6 sm:px-6 md:px-10 md:py-9">
          {children}
        </main>
      </div>
    </div>
  );
}
