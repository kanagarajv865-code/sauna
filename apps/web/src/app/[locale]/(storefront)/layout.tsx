import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isAdminRole } from "@privesauna/shared";
import { routing } from "@/i18n/routing";
import { SiteHeader } from "@/components/storefront/site-header";
import { SiteFooter } from "@/components/storefront/site-footer";
import { getServerAuthPrincipal } from "@/lib/rbac";

export default async function StorefrontLayout({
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

  const [brand, nav, home, footer, principal] = await Promise.all([
    getTranslations("brand"),
    getTranslations("nav"),
    getTranslations("home"),
    getTranslations("footer"),
    getServerAuthPrincipal(),
  ]);

  const headerUser = principal
    ? {
        name: principal.name,
        email: principal.email,
        hasPartnerAccess: principal.partnerMemberships.length > 0,
        hasAdminAccess: isAdminRole(principal.platformRole),
      }
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <SiteHeader
        user={headerUser}
        labels={{
          brandName: brand("name"),
          skipToContent: nav("skipToContent"),
          mainNavAria: nav("mainNavAria"),
          mobileNavAria: nav("mobileNavAria"),
          openMenu: nav("openMenu"),
          closeMenu: nav("closeMenu"),
          languageLabel: nav("languageLabel"),
          storefront: nav("storefront"),
          search: nav("search"),
          giftVoucher: nav("giftVoucher"),
          howItWorks: nav("howItWorks"),
          becomePartner: nav("becomePartner"),
          account: nav("account"),
          signIn: nav("signIn"),
          partnerPortal: nav("partnerPortal"),
          adminConsole: nav("adminConsole"),
          workspacesLabel: nav("workspacesLabel"),
        }}
      />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>

      <SiteFooter
        labels={{
          brandName: brand("name"),
          footerNote: home("footerNote"),
          trustLive: footer("trustLive"),
          trustAllIn: footer("trustAllIn"),
          trustPayments: footer("trustPayments"),
          exploreHeading: footer("exploreHeading"),
          regionsHeading: footer("regionsHeading"),
          partnersHeading: footer("partnersHeading"),
          search: nav("search"),
          giftVoucher: nav("giftVoucher"),
          howItWorks: nav("howItWorks"),
          account: nav("account"),
          becomePartner: nav("becomePartner"),
          partnerPortal: nav("partnerPortal"),
          partnerOnboarding: footer("partnerOnboarding"),
          adminConsole: nav("adminConsole"),
          cookiePreferences: nav("cookiePreferences"),
          languageLabel: nav("languageLabel"),
          vatNotice: footer("vatNotice"),
          copyright: footer("copyright"),
        }}
      />
    </div>
  );
}
