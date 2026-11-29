import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { parseEnv } from "@privesauna/shared";
import { ConsentBanner } from "@/components/consent/consent-banner";
import { routing } from "@/i18n/routing";
import "../globals.css";

export const metadata: Metadata = {
  title: "EigenSauna — De beste privé sauna voor de beste prijs",
  description:
    "De beste privé sauna voor de beste prijs, eenvoudig online geboekt. Live suite-beschikbaarheid en transparante all-in prijzen.",
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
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
