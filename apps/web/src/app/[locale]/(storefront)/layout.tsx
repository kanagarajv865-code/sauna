import { getTranslations } from "next-intl/server";
import { Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { CookiePreferencesTrigger } from "@/components/consent/consent-banner";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [brand, nav, home, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("home"),
    getServerAuthPrincipal(),
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <span className="inline-block h-3 w-3 rounded-full bg-bronze" aria-hidden="true" />
            <span className="font-serif text-2xl tracking-tight text-charcoal">
              {brand("name")}
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm text-charcoal-soft md:flex">
            <Link href="/" className="transition-colors hover:text-charcoal">
              {nav("storefront")}
            </Link>
            <Link href="/zoeken" className="transition-colors hover:text-charcoal">
              {nav("search")}
            </Link>
            <Link href="/cadeaubon" className="transition-colors hover:text-charcoal">
              {nav("giftVoucher")}
            </Link>
            <Link href="/hoe-werkt-het" className="transition-colors hover:text-charcoal">
              {nav("howItWorks")}
            </Link>
            <Link href="/partner-worden" className="transition-colors hover:text-charcoal">
              {nav("becomePartner")}
            </Link>
            {principal ? (
              <Link href="/account" className="transition-colors hover:text-charcoal">
                {nav("account")}
              </Link>
            ) : null}
            <Link href="/partner" className="transition-colors hover:text-charcoal">
              {nav("partnerPortal")}
            </Link>
            <Link href="/admin" className="transition-colors hover:text-charcoal">
              {nav("adminConsole")}
            </Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/zoeken"
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-charcoal md:hidden"
            >
              {nav("search")}
            </Link>
            <LocaleSwitcher />
            <Button asChild variant={principal ? "outline" : "charcoal"} size="sm">
              <Link href={principal ? "/account" : "/inloggen"}>
                {principal ? principal.name.split(" ")[0] : nav("signIn")}
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-border bg-surface/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 text-sm text-ink-muted md:flex-row md:items-center md:justify-between">
          <div>
            <p className="font-serif text-lg text-charcoal">{brand("name")}</p>
            <p className="mt-1 text-xs">{home("footerNote")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <Link href="/zoeken" className="hover:text-charcoal">
              {nav("search")}
            </Link>
            <Link href="/cadeaubon" className="hover:text-charcoal">
              {nav("giftVoucher")}
            </Link>
            <Link href="/hoe-werkt-het" className="hover:text-charcoal">
              {nav("howItWorks")}
            </Link>
            <Link href="/partner-worden" className="hover:text-charcoal">
              {nav("becomePartner")}
            </Link>
            <Link href="/regio/amsterdam" className="hover:text-charcoal">
              Amsterdam
            </Link>
            <Link href="/regio/utrecht" className="hover:text-charcoal">
              Utrecht
            </Link>
            <Link href="/regio/veluwe" className="hover:text-charcoal">
              Veluwe
            </Link>
            <Link href="/account" className="hover:text-charcoal">
              {nav("account")}
            </Link>
            <Link href="/partner" className="hover:text-charcoal">
              {nav("partnerPortal")}
            </Link>
            <Link href="/admin" className="hover:text-charcoal">
              {nav("adminConsole")}
            </Link>
            <CookiePreferencesTrigger label={nav("cookiePreferences")} />
          </div>
        </div>
      </footer>
    </div>
  );
}
