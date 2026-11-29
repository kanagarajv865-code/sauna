import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { parseEnv } from "@privesauna/shared";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { GiftVoucherClient } from "@/components/storefront/gift-voucher-client";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  return {
    title: "EigenSauna Cadeaubon — Geef een privé sauna cadeau",
    description:
      "Koop een digitale EigenSauna cadeaubon, 2 jaar geldig bij alle privé sauna suites in Nederland.",
    alternates: {
      canonical: buildLocalizedUrl(baseUrl, activeLocale, "/cadeaubon"),
      languages: buildLocaleAlternates(baseUrl, "/cadeaubon"),
    },
  };
}

export default async function GiftVoucherPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }
  return <GiftVoucherClient />;
}
