import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { preload } from "react-dom";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { parseEnv } from "@privesauna/shared";
import { ConsentBannerLoader } from "@/components/consent/consent-banner-loader";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl, resolveAppLocale } from "@/i18n/urls";
import frauncesLatinNormalUrl from "@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2";
import plusJakartaLatinNormalUrl from "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/fraunces/full-italic.css";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/plus-jakarta-sans/wght-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "../globals.css";

// Every HTML page receives a per-request CSP nonce from middleware, so dynamic
// rendering ensures Next.js attaches the matching nonce to all <script> tags.
export const dynamic = "force-dynamic";

const OG_LOCALE_MAP: Record<string, string> = {
  nl: "nl_NL",
  en: "en_GB",
  de: "de_DE",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#faf8f4",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = resolveAppLocale(rawLocale);
  const [brand, home] = await Promise.all([
    getTranslations({ locale, namespace: "brand" }),
    getTranslations({ locale, namespace: "home" }),
  ]);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  return {
    metadataBase: new URL(baseUrl),
    title: `${brand("name")} — ${brand("tagline")}`,
    description: home("heroSubtitle"),
    alternates: {
      canonical: buildLocalizedUrl(baseUrl, locale, "/"),
      languages: buildLocaleAlternates(baseUrl, "/"),
    },
    openGraph: {
      siteName: brand("name"),
      type: "website",
      locale: OG_LOCALE_MAP[locale] ?? "nl_NL",
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  // Preload the two critical above-the-fold Latin variable fonts in parallel with CSS
  // so headline (Fraunces) and body (Plus Jakarta Sans) paint with minimal LCP waterfall.
  preload(frauncesLatinNormalUrl, {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  preload(plusJakartaLatinNormalUrl, {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });

  // Reading request headers guarantees dynamic nonce propagation on every page.
  await headers();
  setRequestLocale(locale);
  const allMessages = await getMessages({ locale });
  const homeMessages =
    allMessages.home && typeof allMessages.home === "object"
      ? (allMessages.home as Record<string, unknown>)
      : null;
  const searchMessages =
    allMessages.search && typeof allMessages.search === "object"
      ? (allMessages.search as Record<string, unknown>)
      : null;
  // Only serialize namespaces (and minimal shared keys) actually read by Client Components.
  const clientMessages = {
    ...(allMessages.auth ? { auth: allMessages.auth } : {}),
    ...(allMessages.nav ? { nav: allMessages.nav } : {}),
    ...(allMessages.localeSwitcher ? { localeSwitcher: allMessages.localeSwitcher } : {}),
    ...(allMessages.consent ? { consent: allMessages.consent } : {}),
    ...(allMessages.booking ? { booking: allMessages.booking } : {}),
    ...(allMessages.account ? { account: allMessages.account } : {}),
    ...(allMessages.voucher ? { voucher: allMessages.voucher } : {}),
    ...(allMessages.checkoutTrust ? { checkoutTrust: allMessages.checkoutTrust } : {}),
    ...(allMessages.gallery ? { gallery: allMessages.gallery } : {}),
    ...(allMessages.states ? { states: allMessages.states } : {}),
    ...(searchMessages?.hours ? { search: { hours: searchMessages.hours } } : {}),
    ...(homeMessages?.guestSingular || homeMessages?.guestPlural
      ? {
          home: {
            ...(homeMessages.guestSingular ? { guestSingular: homeMessages.guestSingular } : {}),
            ...(homeMessages.guestPlural ? { guestPlural: homeMessages.guestPlural } : {}),
          },
        }
      : {}),
  };
  const analyticsProvider = parseEnv().ANALYTICS_PROVIDER;

  return (
    <html lang={locale}>
      <body className="min-h-screen bg-canvas text-charcoal antialiased">
        <NextIntlClientProvider locale={locale} messages={clientMessages}>
          {children}
          <ConsentBannerLoader analyticsProvider={analyticsProvider} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
