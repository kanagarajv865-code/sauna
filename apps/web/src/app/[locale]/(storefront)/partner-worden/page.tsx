import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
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
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, "/partner-worden");
  return {
    title: "Partner worden bij EigenSauna — Meer bezetting, nul dubbele boekingen",
    description:
      "Sluit jouw privé sauna of wellness suite aan op EigenSauna. Tweerichtings-kalendersynchronisatie, automatische btw-facturatie, SEPA-uitbetalingen en volledige controle over tarieven.",
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/partner-worden"),
    },
    openGraph: {
      title: "Partner worden bij EigenSauna — Meer bezetting, nul dubbele boekingen",
      description:
        "Sluit jouw privé sauna of wellness suite aan op EigenSauna. Tweerichtings-kalendersynchronisatie, automatische btw-facturatie, SEPA-uitbetalingen en volledige controle over tarieven.",
      url: canonical,
      siteName: "EigenSauna",
      type: "website",
    },
  };
}

const BENEFITS = [
  {
    title: "Gegarandeerde dubbele-boeking bescherming",
    body: "Suite-tijdslots worden atomisch vergrendeld in PostgreSQL inclusief jouw ingestelde schoonmaakbuffer (standaard 30 minuten).",
  },
  {
    title: "Tweerichtings Google, Microsoft & iCal sync",
    body: "Koppel je bestaande agenda binnen twee minuten. Eigen boekingen blokkeren direct op EigenSauna en nieuwe EigenSauna-reserveringen verschijnen automatisch in jouw agenda.",
  },
  {
    title: "Geautomatiseerde Nederlandse btw-facturen & SEPA",
    body: "Heldere commissieafrekeningen per periode, automatische btw-specificatie voor gasten en overzichtelijke SEPA-uitbetalingen vanuit het partnerportaal.",
  },
  {
    title: "Eigen huisregels, staffelprijzen & add-ons",
    body: "Bepaal zelf piek- en daltarieven, extra gast-toeslagen, arrangementen (badjassen, fruit, massage-opties) en jouw gewenste annuleringsprofiel.",
  },
];

export default async function BecomePartnerPage({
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
    { name: "Partner worden", url: buildLocalizedUrl(baseUrl, activeLocale, "/partner-worden") },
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
        <span className="text-charcoal">Partner worden</span>
      </nav>

      <section className="ps-band-atmosphere ps-reveal rounded-3xl border border-border p-5 shadow-soft sm:p-12">
        <div className="max-w-3xl space-y-4">
          <Badge tone="sage" className="type-kicker">Voor privé sauna ondernemers</Badge>
          <h1 className="type-display text-3xl font-normal text-charcoal sm:text-5xl">
            Vul rustige uren met directe, betrouwbare online reserveringen.
          </h1>
          <p className="type-lead text-base text-ink-muted">
            EigenSauna is gebouwd rond de praktijk van Nederlandse privé sauna locaties: geen
            handmatige bevestigingsmails, geen dubbele boekingen en volledige transparantie over
            uitbetalingen en reviews.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild>
              <Link href="/partner/onboarding">Start locatie-aanmelding</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/partner">Naar partnerportaal</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        {BENEFITS.map((item) => (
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
            <h2 className="font-serif text-2xl text-charcoal">
              Klaar om jouw wellness suites live te zetten?
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Doorloop onze 5-staps onboarding met KvK-, IBAN- en agendakoppeling in minder dan 10
              minuten.
            </p>
          </div>
          <Button asChild variant="charcoal">
            <Link href="/partner/onboarding">Locatie aanmelden</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
