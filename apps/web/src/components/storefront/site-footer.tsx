import { Link } from "@/i18n/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { CookiePreferencesTrigger } from "@/components/consent/cookie-preferences-trigger";
import { FOOTER_REGIONS } from "@/lib/nav-utils";

export interface SiteFooterLabels {
  brandName: string;
  footerNote: string;
  trustLive: string;
  trustAllIn: string;
  trustPayments: string;
  exploreHeading: string;
  regionsHeading: string;
  partnersHeading: string;
  search: string;
  giftVoucher: string;
  howItWorks: string;
  account: string;
  becomePartner: string;
  partnerPortal: string;
  partnerOnboarding: string;
  adminConsole: string;
  cookiePreferences: string;
  languageLabel: string;
  vatNotice: string;
  copyright: string;
}

export function SiteFooter({ labels }: { labels: SiteFooterLabels }) {
  return (
    <footer className="cv-auto ps-band-atmosphere border-t border-border text-charcoal-soft">
      {/* Quiet-luxury trust strip */}
      <div className="border-b border-border/80 bg-surface-elevated/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 text-xs text-ink-muted sm:px-6">
          <div className="flex items-center gap-2">
            <span className="ps-live-dot h-2 w-2 rounded-full bg-sage text-sage" aria-hidden="true" />
            <span>{labels.trustLive}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-bronze" aria-hidden="true" />
            <span>{labels.trustAllIn}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-charcoal" aria-hidden="true" />
            <span>{labels.trustPayments}</span>
          </div>
        </div>
      </div>

      {/* Main 4-column directory */}
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <Link
            href="/"
            aria-label={`${labels.brandName} — startpagina`}
            className="inline-block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <BrandMark name={labels.brandName} size="sm" />
          </Link>
          <p className="max-w-xs text-sm leading-relaxed text-ink-muted">
            {labels.footerNote}
          </p>
          <div className="pt-1">
            <LocaleSwitcher ariaLabel={labels.languageLabel} />
          </div>
        </div>

        <nav aria-labelledby="footer-explore-heading" className="space-y-2 lg:col-span-3">
          <h2 id="footer-explore-heading" className="type-kicker text-charcoal">
            {labels.exploreHeading}
          </h2>
          <ul className="space-y-0.5 text-sm text-ink-muted sm:space-y-2">
            <li>
              <Link
                href="/zoeken"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.search}
              </Link>
            </li>
            <li>
              <Link
                href="/cadeaubon"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.giftVoucher}
              </Link>
            </li>
            <li>
              <Link
                href="/hoe-werkt-het"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.howItWorks}
              </Link>
            </li>
            <li>
              <Link
                href="/account"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.account}
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-labelledby="footer-regions-heading" className="space-y-2 lg:col-span-3">
          <h2 id="footer-regions-heading" className="type-kicker text-charcoal">
            {labels.regionsHeading}
          </h2>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm text-ink-muted sm:gap-y-2">
            {FOOTER_REGIONS.map((region) => (
              <li key={region.slug}>
                <Link
                  href={`/regio/${region.slug}`}
                  className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
                >
                  {region.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-labelledby="footer-partners-heading" className="space-y-2 lg:col-span-2">
          <h2 id="footer-partners-heading" className="type-kicker text-charcoal">
            {labels.partnersHeading}
          </h2>
          <ul className="space-y-0.5 text-sm text-ink-muted sm:space-y-2">
            <li>
              <Link
                href="/partner-worden"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.becomePartner}
              </Link>
            </li>
            <li>
              <Link
                href="/partner"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.partnerPortal}
              </Link>
            </li>
            <li>
              <Link
                href="/partner/onboarding"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.partnerOnboarding}
              </Link>
            </li>
            <li>
              <Link
                href="/admin"
                className="inline-flex min-h-[44px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
              >
                {labels.adminConsole}
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      {/* Bottom legal & preferences strip */}
      <div className="safe-bottom border-t border-border/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>{labels.copyright}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>{labels.vatNotice}</span>
            <span aria-hidden="true" className="text-border-strong">
              ·
            </span>
            <CookiePreferencesTrigger label={labels.cookiePreferences} />
          </div>
        </div>
      </div>
    </footer>
  );
}
