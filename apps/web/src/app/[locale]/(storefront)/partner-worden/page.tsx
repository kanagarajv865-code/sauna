import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { parseEnv, serializeJsonLd } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { buildBreadcrumbJsonLd } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const [t, nav] = await Promise.all([
    getTranslations({ locale: activeLocale, namespace: "becomePartner" }),
    getTranslations({ locale: activeLocale, namespace: "nav" }),
  ]);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, "/partner-worden");
  const title = `${nav("becomePartner")} — EigenSauna`;
  const description = t("subtitle");
  return {
    title,
    description,
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/partner-worden"),
    },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "EigenSauna",
      type: "website",
    },
  };
}

export default async function BecomePartnerPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  setRequestLocale(activeLocale);
  const [t, nav] = await Promise.all([
    getTranslations({ locale: activeLocale, namespace: "becomePartner" }),
    getTranslations({ locale: activeLocale, namespace: "nav" }),
  ]);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  const benefits = [
    { title: t("benefit1Title"), body: t("benefit1Body") },
    { title: t("benefit2Title"), body: t("benefit2Body") },
    { title: t("benefit3Title"), body: t("benefit3Body") },
    { title: t("benefit4Title"), body: t("benefit4Body") },
  ];

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "EigenSauna", url: buildLocalizedUrl(baseUrl, activeLocale, "/") },
    { name: nav("becomePartner"), url: buildLocalizedUrl(baseUrl, activeLocale, "/partner-worden") },
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:space-y-12 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />

      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-charcoal">
          EigenSauna
        </Link>
        <span>/</span>
        <span className="text-charcoal">{nav("becomePartner")}</span>
      </nav>

      <section className="ps-band-atmosphere ps-reveal rounded-3xl border border-border p-5 shadow-soft sm:p-12">
        <div className="max-w-3xl space-y-4">
          <Badge tone="sage" className="type-kicker">
            {t("eyebrow")}
          </Badge>
          <h1 className="type-display text-3xl font-normal text-charcoal sm:text-5xl">
            {t("title")}
          </h1>
          <p className="type-lead text-base text-ink-muted">{t("subtitle")}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild>
              <Link href="/partner/onboarding">{t("ctaStart")}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/partner">{t("ctaPortal")}</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        {benefits.map((item) => (
          <Card key={item.title}>
            <CardHeader>
              <CardTitle>{item.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-ink-muted">{item.body}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="rounded-2xl border border-border bg-surface/60 p-6 sm:p-8">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-serif text-2xl text-charcoal">{t("readyTitle")}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t("readyBody")}</p>
          </div>
          <Button asChild variant="charcoal">
            <Link href="/partner/onboarding">{t("readyCta")}</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
