import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { parseEnv, serializeJsonLd } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { GiftVoucherClient } from "@/components/storefront/gift-voucher-client";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, "/cadeaubon");

  return {
    title: "EigenSauna Cadeaubon — Geef een privé sauna cadeau",
    description:
      "Koop een digitale EigenSauna cadeaubon, 2 jaar geldig bij alle privé sauna suites in Nederland.",
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/cadeaubon"),
    },
    openGraph: {
      title: "EigenSauna Cadeaubon — Geef een privé sauna cadeau",
      description:
        "Koop een digitale EigenSauna cadeaubon, 2 jaar geldig bij alle privé sauna suites in Nederland.",
      url: canonical,
      siteName: "EigenSauna",
      type: "website",
    },
  };
}

export default async function GiftVoucherPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "EigenSauna", url: buildLocalizedUrl(baseUrl, activeLocale, "/") },
    { name: "Cadeaubon", url: buildLocalizedUrl(baseUrl, activeLocale, "/cadeaubon") },
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-charcoal">
          EigenSauna
        </Link>
        <span>/</span>
        <span className="text-charcoal">Cadeaubon</span>
      </nav>
      <GiftVoucherClient />
    </div>
  );
}
