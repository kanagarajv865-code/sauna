import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { parseEnv, serializeJsonLd } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { buildBreadcrumbJsonLd, buildFaqJsonLd } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const t = await getTranslations({ locale: activeLocale, namespace: "howItWorks" });
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, "/hoe-werkt-het");
  const title = `${t("eyebrow")} — EigenSauna`;
  const description = t("subtitle");
  return {
    title,
    description,
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/hoe-werkt-het"),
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

export default async function HowItWorksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  setRequestLocale(activeLocale);
  const [t, nav] = await Promise.all([
    getTranslations({ locale: activeLocale, namespace: "howItWorks" }),
    getTranslations({ locale: activeLocale, namespace: "nav" }),
  ]);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  const steps = [
    { step: "01", title: t("step1Title"), body: t("step1Body") },
    { step: "02", title: t("step2Title"), body: t("step2Body") },
    { step: "03", title: t("step3Title"), body: t("step3Body") },
  ];

  const faqs = [
    { question: t("faq1Q"), answer: t("faq1A") },
    { question: t("faq2Q"), answer: t("faq2A") },
    { question: t("faq3Q"), answer: t("faq3A") },
    { question: t("faq4Q"), answer: t("faq4A") },
  ];

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "EigenSauna", url: buildLocalizedUrl(baseUrl, activeLocale, "/") },
    { name: nav("howItWorks"), url: buildLocalizedUrl(baseUrl, activeLocale, "/hoe-werkt-het") },
  ]);
  const faqJsonLd = buildFaqJsonLd(faqs);

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:space-y-12 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd) }}
      />

      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-charcoal">
          EigenSauna
        </Link>
        <span>/</span>
        <span className="text-charcoal">{nav("howItWorks")}</span>
      </nav>

      <section className="ps-reveal max-w-3xl space-y-4">
        <Badge tone="bronze" className="type-kicker">
          {t("eyebrow")}
        </Badge>
        <h1 className="type-display text-3xl font-normal text-charcoal sm:text-5xl">
          {t("title")}
        </h1>
        <p className="type-lead text-base text-ink-muted">{t("subtitle")}</p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild>
            <Link href="/zoeken">{t("ctaSearch")}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/cadeaubon">{t("ctaVoucher")}</Link>
          </Button>
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-3">
        {steps.map((item) => (
          <Card key={item.step}>
            <CardHeader>
              <span className="type-editorial-italic type-numeric text-3xl text-bronze">
                {item.step}
              </span>
              <CardTitle className="mt-2">{item.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-ink-muted">{item.body}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-3xl text-charcoal">{t("faqHeading")}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {faqs.map((faq) => (
            <Card key={faq.question}>
              <CardHeader>
                <CardTitle className="text-base">{faq.question}</CardTitle>
                <CardDescription className="pt-1 leading-relaxed">{faq.answer}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-surface/60 p-6 sm:p-8">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-serif text-2xl text-charcoal">
              Klaar om een privé sauna te boeken?
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Vergelijk direct beschikbare tijdslots en transparante all-in tarieven bij jou in de buurt.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="charcoal">
              <Link href="/zoeken">Vind jouw perfecte privé sauna</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/partner-worden">Partner worden</Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
