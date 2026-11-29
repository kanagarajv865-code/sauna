import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { parseEnv } from "@privesauna/shared";
import { ConsentBanner } from "@/components/consent/consent-banner";
import { routing } from "@/i18n/routing";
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

export const metadata: Metadata = {
  title: "EigenSauna — De beste privé sauna voor de beste prijs",
  description:
    "De beste privé sauna voor de beste prijs, eenvoudig online geboekt. Live suite-beschikbaarheid en transparante all-in prijzen.",
};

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
  const messages = await getMessages();
  const analyticsProvider = parseEnv().ANALYTICS_PROVIDER;

  return (
    <html lang={locale}>
      <body className="min-h-screen bg-canvas text-charcoal antialiased">
        <NextIntlClientProvider messages={messages}>
          {children}
          <ConsentBanner analyticsProvider={analyticsProvider} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
