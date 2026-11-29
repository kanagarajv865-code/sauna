import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { parseEnv } from "@privesauna/shared";
import { ConsentBanner } from "@/components/consent/consent-banner";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl, resolveAppLocale } from "@/i18n/urls";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/fraunces/full-italic.css";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/plus-jakarta-sans/wght-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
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

  // Reading request headers guarantees dynamic nonce propagation on every page.
  await headers();
  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const analyticsProvider = parseEnv().ANALYTICS_PROVIDER;

  return (
    <html lang={locale}>
      <body className="min-h-screen bg-canvas text-charcoal antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          {children}
          <ConsentBanner analyticsProvider={analyticsProvider} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
