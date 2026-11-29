import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import {
  EUROPE_AMSTERDAM_TZ,
  formatEuroCents,
  parseEnv,
  serializeJsonLd,
  utcToLocalDateString,
} from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { VenueVisual } from "@/components/storefront/venue-visual";
import { SuiteBookingWidget } from "@/components/storefront/suite-booking-widget";
import {
  CANCELLATION_POLICY_SUMMARY,
  getFacilityLabel,
  getPublicLocationBySlug,
} from "@/lib/storefront";
import { buildFaqJsonLd, buildLocalBusinessJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const location = await getPublicLocationBySlug(slug);
  if (!location) {
    return { title: "Locatie niet gevonden — EigenSauna" };
  }
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const desc =
    location.description?.slice(0, 155) ??
    `Boek ${location.name} in ${location.city} met live beschikbaarheid en transparante all-in prijzen op EigenSauna.`;
  return {
    title: `${location.name} (${location.city}) — Privé sauna | EigenSauna`,
    description: desc,
    alternates: {
      canonical: `${baseUrl}/${locale}/sauna/${location.slug}`,
      languages: {
        nl: `${baseUrl}/nl/sauna/${location.slug}`,
        en: `${baseUrl}/en/sauna/${location.slug}`,
        de: `${baseUrl}/de/sauna/${location.slug}`,
      },
    },
  };
}

export default async function LocationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, slug }, sp] = await Promise.all([params, searchParams]);
  const location = await getPublicLocationBySlug(slug);
  if (!location) {
    notFound();
  }

  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const minPriceCents = location.suites
    .flatMap((s) => s.durationOptions.map((d) => d.priceCents))
    .reduce<number | null>((min, p) => (min === null || p < min ? p : min), null);
  const localBusinessJsonLd = buildLocalBusinessJsonLd({
    baseUrl,
    locale,
    slug: location.slug,
    name: location.name,
    description: location.description ?? `${location.name} in ${location.city}`,
    city: location.city,
    postcode: location.postcode,
    addressLine1: location.addressLine1,
    latitude: location.latitude,
    longitude: location.longitude,
    ratingAvg: location.ratingAvg,
    reviewCount: location.reviewCount,
    minPriceCents,
  });
  const faqJsonLd =
    location.faqs.length > 0 ? buildFaqJsonLd(location.faqs) : null;

  const today = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);
  const tomorrow = utcToLocalDateString(new Date(Date.now() + 86_400_000), EUROPE_AMSTERDAM_TZ);
  const requestedDate = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date)
    ? sp.date
    : tomorrow;

  const policy =
    CANCELLATION_POLICY_SUMMARY[location.cancellationPolicyType] ??
    CANCELLATION_POLICY_SUMMARY.MODERATE!;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(localBusinessJsonLd) }}
      />
      {faqJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd) }}
        />
      ) : null}
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-charcoal">
          EigenSauna
        </Link>
        <span>/</span>
        <Link href="/zoeken" className="hover:text-charcoal">
          Zoeken
        </Link>
        <span>/</span>
        <Link
          href={`/zoeken?city=${encodeURIComponent(location.city)}`}
          className="hover:text-charcoal"
        >
          {location.city}
        </Link>
        <span>/</span>
        <span className="text-charcoal">{location.name}</span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
        <div className="space-y-8">
          <div className="overflow-hidden rounded-xl border border-border">
            <VenueVisual
              slug={location.slug}
              label={location.name}
              imageUrl={location.coverImageUrl}
              className="h-72 w-full sm:h-96"
            />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="bronze">{location.city}</Badge>
              {location.reviewCount > 0 ? (
                <Badge tone="sage">
                  ★ {location.ratingAvg.toFixed(1)} · {location.reviewCount}{" "}
                  {location.reviewCount === 1 ? "geverifieerde review" : "geverifieerde reviews"}
                </Badge>
              ) : (
                <Badge tone="sand">Nieuw op EigenSauna</Badge>
              )}
              {location.depositBps > 0 ? (
                <Badge tone="sand">
                  {(location.depositBps / 100).toFixed(0)}% aanbetaling mogelijk
                </Badge>
              ) : null}
            </div>
            <h1 className="type-display text-3xl font-normal text-charcoal md:text-5xl">
              {location.name}
            </h1>
            <p className="type-numeric text-sm text-ink-muted">
              {location.addressLine1}, {location.postcode} {location.city}
              {location.province ? ` (${location.province})` : ""} · Vanaf{" "}
              <strong className="font-semibold text-charcoal">
                {formatEuroCents(location.minPriceCents)}
              </strong>{" "}
              incl. BTW
            </p>
          </div>

          {location.description ? (
            <section className="space-y-2">
              <h2 className="font-serif text-2xl text-charcoal">Over deze privé sauna</h2>
              <p className="leading-relaxed text-charcoal-soft">{location.description}</p>
            </section>
          ) : null}

          <section className="space-y-3">
            <h2 className="font-serif text-2xl text-charcoal">Faciliteiten</h2>
            <div className="flex flex-wrap gap-2">
              {location.facilities.map((fac) => (
                <span
                  key={fac}
                  className="rounded-full border border-border bg-surface/80 px-3.5 py-1.5 text-xs font-medium text-charcoal"
                >
                  {getFacilityLabel(fac)}
                </span>
              ))}
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg">{policy.title}</CardTitle>
                <CardDescription>{policy.summary}</CardDescription>
              </CardHeader>
            </Card>
            {location.directions ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg">Bereikbaarheid &amp; parkeren</CardTitle>
                  <CardDescription>{location.directions}</CardDescription>
                </CardHeader>
              </Card>
            ) : null}
          </section>

          {location.faqs.length > 0 ? (
            <section className="space-y-3">
              <h2 className="font-serif text-2xl text-charcoal">Veelgestelde vragen</h2>
              <div className="space-y-2.5">
                {location.faqs.map((faq, idx) => (
                  <details
                    key={idx}
                    className="rounded-lg border border-border bg-surface-elevated p-4"
                  >
                    <summary className="cursor-pointer font-medium text-charcoal">
                      {faq.question}
                    </summary>
                    <p className="mt-2 text-sm leading-relaxed text-ink-muted">{faq.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          ) : null}

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl text-charcoal">Geverifieerde beoordelingen</h2>
              <span className="text-xs text-ink-muted">Alleen na afgerond verblijf</span>
            </div>
            {location.reviews.length === 0 ? (
              <Card>
                <CardContent className="p-6 text-sm text-ink-muted">
                  Nog geen geverifieerde beoordelingen geplaatst voor deze locatie. Na een afgeronde
                  reservering kun je via Mijn account een review delen.
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {location.reviews.map((review) => (
                  <Card key={review.id}>
                    <CardContent className="space-y-2 p-5">
                      <div className="flex items-center justify-between text-xs text-ink-muted">
                        <span className="font-medium text-charcoal">
                          {review.customerFirstName} · {review.suiteName}
                        </span>
                        <Badge tone="sage" className="type-numeric">★ {review.ratingOverall}/5</Badge>
                      </div>
                      <p className="text-sm leading-relaxed text-charcoal-soft">{review.comment}</p>
                      <div className="type-numeric flex flex-wrap gap-3 pt-1 text-[11px] text-ink-muted">
                        <span>Hygiëne {review.ratingCleanliness}/5</span>
                        <span>Privacy {review.ratingPrivacy}/5</span>
                        <span>Faciliteiten {review.ratingFacilities}/5</span>
                        <span>Prijs-kwaliteit {review.ratingValue}/5</span>
                      </div>
                      {review.partnerReply ? (
                        <div className="mt-2 rounded-md border border-border bg-surface/60 p-3 text-xs text-charcoal-soft">
                          <span className="font-medium text-charcoal">Reactie van locatie: </span>
                          {review.partnerReply}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="lg:sticky lg:top-24">
          <SuiteBookingWidget
            location={location}
            defaultDate={requestedDate}
            minDate={today}
          />
        </div>
      </div>
    </div>
  );
}
