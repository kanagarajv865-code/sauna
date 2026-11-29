import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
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
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, "/hoe-werkt-het");
  return {
    title: "Hoe werkt EigenSauna? — Privé sauna boeken met live beschikbaarheid",
    description:
      "In 3 stappen een volledig besloten privé sauna in Nederland boeken. Gegarandeerde 30-minuten schoonmaakbuffer, transparante all-in prijzen en directe bevestiging.",
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/hoe-werkt-het"),
    },
    openGraph: {
      title: "Hoe werkt EigenSauna? — Privé sauna boeken met live beschikbaarheid",
      description:
        "In 3 stappen een volledig besloten privé sauna in Nederland boeken. Gegarandeerde 30-minuten schoonmaakbuffer, transparante all-in prijzen en directe bevestiging.",
      url: canonical,
      siteName: "EigenSauna",
      type: "website",
    },
  };
}

const STEPS = [
  {
    step: "01",
    title: "Kies locatie, faciliteiten en live tijdslot",
    body: "Filter op plaats, straal, Finse sauna, jacuzzi, zwembad of infrarood. Elk getoond tijdslot komt rechtstreeks uit onze live suite-agenda zonder vertraagde aanvragen.",
  },
  {
    step: "02",
    title: "Directe reservering zonder dubbele boekingen",
    body: "Tijdens het afrekenen houden we jouw suite 12 minuten exclusief voor je vast. Tussen twee gasten rekenen we standaard minimaal 30 minuten schoonmaaktijd.",
  },
  {
    step: "03",
    title: "Transparante all-in prijs & directe bevestiging",
    body: "Je ziet vooraf exact het totaalbedrag inclusief extra gasten, gekozen duur en 21% btw. Na betaling ontvang je direct je bevestiging, aankomstinstructies en btw-factuur.",
  },
];

const FAQS = [
  {
    question: "Is een suite op EigenSauna echt 100% privé?",
    answer:
      "Ja. Elke boeking reserveert de volledige wellness suite exclusief voor jouw gezelschap. Er zijn geen andere gasten aanwezig tijdens jouw sessie.",
  },
  {
    question: "Hoe voorkomt EigenSauna dubbele boekingen?",
    answer:
      "Onze boekingsengine blokkeert tijdslots op suite-niveau direct in PostgreSQL met automatische schoonmaakbuffers en tweerichtings-synchronisatie met partneragenda's.",
  },
  {
    question: "Zijn alle prijzen inclusief btw en schoonmaak?",
    answer:
      "Ja, elke getoonde prijs is een transparante all-in prijs inclusief 21% btw. Eventuele optionele extra's zoals badjassen of arrangementen kies je zelf tijdens het boeken.",
  },
  {
    question: "Kan ik een cadeaubon of vriendencode gebruiken?",
    answer:
      "Zeker. EigenSauna cadeaubonnen (2 jaar geldig) en vriendencodes (€15 voordeel) kunnen direct worden gevalideerd en toegepast bij het afrekenen.",
  },
];

export default async function HowItWorksPage({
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
    { name: "Hoe werkt het", url: buildLocalizedUrl(baseUrl, activeLocale, "/hoe-werkt-het") },
  ]);
  const faqJsonLd = buildFaqJsonLd(FAQS);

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
        <span className="text-charcoal">Hoe werkt het</span>
      </nav>

      <section className="ps-reveal max-w-3xl space-y-4">
        <Badge tone="bronze" className="type-kicker">Hoe werkt EigenSauna</Badge>
        <h1 className="type-display text-3xl font-normal text-charcoal sm:text-5xl">
          Privé wellness boeken zonder gedoe, wachttijden of verborgen toeslagen.
        </h1>
        <p className="type-lead text-base text-ink-muted">
          EigenSauna verbindt je rechtstreeks met de live beschikbaarheid van geselecteerde privé
          sauna suites door heel Nederland.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild>
            <Link href="/zoeken">Bekijk live beschikbaarheid</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/cadeaubon">Geef een cadeaubon cadeau</Link>
          </Button>
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-3">
        {STEPS.map((item) => (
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
        <h2 className="font-serif text-3xl text-charcoal">Veelgestelde vragen</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {FAQS.map((faq) => (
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
