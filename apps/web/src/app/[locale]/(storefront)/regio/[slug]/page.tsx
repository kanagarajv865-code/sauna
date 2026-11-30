import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { formatEuroCents, parseEnv, serializeJsonLd } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { RegionHeroBackdrop } from "@/components/storefront/region-hero-backdrop";
import { RegionVenueCard, type RegionVenueCardLabels } from "@/components/storefront/region-venue-card";
import { getFacilityLabel, searchPublicLocations } from "@/lib/storefront";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildRegionCollectionJsonLd,
  DUTCH_SEO_REGIONS,
  findSeoRegion,
  getLocalizedRegionContent,
  getRelatedSeoRegions,
  normalizeSeoLocale,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const KNOWN_FACILITY_SLUGS = new Set([
  "finse_sauna",
  "jacuzzi",
  "zwembad",
  "infrarood",
  "stoombad",
  "buiten",
  "overnachting",
  "massage",
  "romantisch",
  "luxe",
]);

const KNOWN_POLICIES = new Set(["FLEXIBLE", "MODERATE", "STRICT", "CUSTOM"]);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const safeLocale = normalizeSeoLocale(locale);
  const t = await getTranslations({ locale: safeLocale, namespace: "region" });
  const region = findSeoRegion(slug);

  if (!region) {
    return {
      title: t("notFoundTitle"),
      robots: { index: false, follow: false },
    };
  }

  const copy = getLocalizedRegionContent(region, safeLocale);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonicalUrl = buildLocalizedUrl(baseUrl, safeLocale, `/regio/${region.slug}`);

  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: {
      canonical: canonicalUrl,
      languages: buildLocaleAlternates(baseUrl, `/regio/${region.slug}`),
    },
    openGraph: {
      title: copy.metaTitle,
      description: copy.metaDescription,
      url: canonicalUrl,
      type: "website",
      locale: safeLocale === "nl" ? "nl_NL" : safeLocale === "de" ? "de_DE" : "en_US",
      siteName: "EigenSauna",
    },
  };
}

export default async function RegionLandingPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const safeLocale = normalizeSeoLocale(locale);
  setRequestLocale(safeLocale);
  const region = findSeoRegion(slug);
  if (!region) {
    notFound();
  }

  const [t, regionalSearch] = await Promise.all([
    getTranslations({ locale: safeLocale, namespace: "region" }),
    searchPublicLocations({
      lat: region.lat,
      lng: region.lng,
      radiusKm: region.radiusKm,
      sort: "distance",
    }),
  ]);

  const results = regionalSearch.locations;
  const fallbackLocations =
    results.length === 0
      ? (await searchPublicLocations({ sort: "rating" })).locations.slice(0, 3)
      : [];

  const copy = getLocalizedRegionContent(region, safeLocale);
  const relatedRegions = getRelatedSeoRegions(region, 3);

  const totalSuites = results.reduce((sum, loc) => sum + loc.suiteCount, 0);
  const lowestPriceCents = results.reduce<number | null>((min, loc) => {
    if (loc.minPriceCents <= 0) return min;
    return min === null || loc.minPriceCents < min ? loc.minPriceCents : min;
  }, null);

  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL;
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: t("breadcrumbHome"), url: buildLocalizedUrl(baseUrl, safeLocale, "/") },
    { name: t("breadcrumbSearch"), url: buildLocalizedUrl(baseUrl, safeLocale, "/zoeken") },
    { name: region.name, url: buildLocalizedUrl(baseUrl, safeLocale, `/regio/${region.slug}`) },
  ]);

  const collectionJsonLd = buildRegionCollectionJsonLd({
    baseUrl,
    locale: safeLocale,
    slug: region.slug,
    name: copy.metaTitle,
    description: copy.metaDescription,
    locations: results,
  });

  const faqJsonLd = buildFaqJsonLd(copy.faqs);

  const resolveFacilityLabel = (facilitySlug: string): string => {
    if (KNOWN_FACILITY_SLUGS.has(facilitySlug)) {
      return t(`facilities.${facilitySlug}` as Parameters<typeof t>[0]);
    }
    return getFacilityLabel(facilitySlug);
  };

  const resolvePolicyLabel = (policyType: string): string => {
    const normalized = KNOWN_POLICIES.has(policyType) ? policyType : "MODERATE";
    return t(`policyLabels.${normalized}` as Parameters<typeof t>[0]);
  };

  const cardLabels: RegionVenueCardLabels = {
    newBadge: t("cardNewBadge"),
    suiteSingular: t("cardSuiteSingular"),
    suitePlural: t("cardSuitePlural"),
    maxGuests: (count) => t("cardMaxGuests", { count }),
    fromLabel: t("cardFromLabel"),
    onRequest: t("statsOnRequest"),
    viewAvailability: t("cardViewAvailability"),
    distanceLabel: (km) => t("cardDistanceFrom", { km, region: region.name }),
    policyLabel: resolvePolicyLabel,
    facilityLabel: resolveFacilityLabel,
  };

  const regionQueryParam = encodeURIComponent(region.name);

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd) }}
      />

      {/* Editorial dark architectural masthead */}
      <section className="relative isolate overflow-hidden bg-[#191613] text-[#faf8f4]">
        <RegionHeroBackdrop slug={region.slug} />

        <div className="mx-auto max-w-6xl px-4 pb-10 pt-8 sm:px-6 sm:pb-12 sm:pt-10">
          <nav
            aria-label={t("breadcrumbAria")}
            className="text-xs text-[#d6cab9]/80"
          >
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <li>
                <Link
                  href="/"
                  className="inline-flex min-h-[36px] items-center rounded-sm transition-colors hover:text-[#faf8f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191613] sm:min-h-0"
                >
                  {t("breadcrumbHome")}
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link
                  href="/zoeken"
                  className="inline-flex min-h-[36px] items-center rounded-sm transition-colors hover:text-[#faf8f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191613] sm:min-h-0"
                >
                  {t("breadcrumbSearch")}
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-[#faf8f4]">
                {region.name}
              </li>
            </ol>
          </nav>

          <header className="mt-7 max-w-3xl">
            <div className="ps-reveal type-kicker inline-flex items-center gap-3 text-[11px] font-medium text-[#e5d5be]">
              <span className="h-px w-7 bg-bronze" aria-hidden="true" />
              <span>
                {region.province} · {t(`kindLabels.${region.kind}` as Parameters<typeof t>[0])}
              </span>
            </div>

            <h1 className="ps-reveal ps-reveal-delay-1 type-display mt-4 text-4xl font-normal leading-[1.08] tracking-[-0.02em] text-[#faf8f4] sm:text-5xl lg:text-[3.4rem]">
              {copy.headline}{" "}
              <span className="type-editorial-italic text-[#e5d5be]">
                — {copy.headlineAccent}
              </span>
            </h1>

            <p className="ps-reveal ps-reveal-delay-2 type-lead mt-5 max-w-2xl text-base leading-relaxed text-[#e6ddd0]/90 sm:text-[1.06rem]">
              {copy.intro}
            </p>

            <div className="ps-reveal ps-reveal-delay-3 mt-7 flex flex-wrap items-center gap-3">
              <Link
                href={`/zoeken?lat=${region.lat}&lng=${region.lng}&radius_km=${region.radiusKm}&sort=distance&available_today=true`}
                className="inline-flex h-11 items-center gap-2.5 rounded-lg bg-bronze px-5 text-sm font-medium text-[#faf8f4] shadow-sm transition-colors hover:bg-[#805e38] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191613]"
              >
                <span className="ps-live-dot text-[#7db592]" aria-hidden="true" />
                <span>{t("heroAvailableToday", { region: region.name })}</span>
              </Link>

              <Link
                href={`/zoeken?lat=${region.lat}&lng=${region.lng}&radius_km=${region.radiusKm}&sort=distance&view=map`}
                className="group inline-flex h-11 items-center gap-2 rounded-lg border border-[#faf8f4]/25 bg-[#faf8f4]/[0.07] px-5 text-sm font-medium text-[#faf8f4] backdrop-blur-sm transition-colors hover:border-[#e5d5be]/60 hover:bg-[#faf8f4]/15"
              >
                <span>{t("heroExploreMap")}</span>
                <span className="ps-arrow-glide" aria-hidden="true">→</span>
              </Link>
            </div>
          </header>
        </div>

        {/* Architectural regional live telemetry bar */}
        <div className="border-t border-[#faf8f4]/12 bg-[#14110e]/60 backdrop-blur-sm">
          <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-4 sm:gap-6 sm:px-6">
            <div>
              <dt className="type-kicker text-[10px] text-[#d6cab9]/75">{t("statsVenues")}</dt>
              <dd className="type-numeric ps-tabular mt-1 font-serif text-2xl text-[#faf8f4]">
                {results.length}
              </dd>
            </div>
            <div>
              <dt className="type-kicker text-[10px] text-[#d6cab9]/75">{t("statsSuites")}</dt>
              <dd className="type-numeric ps-tabular mt-1 font-serif text-2xl text-[#faf8f4]">
                {totalSuites}
              </dd>
            </div>
            <div>
              <dt className="type-kicker text-[10px] text-[#d6cab9]/75">{t("statsStartingFrom")}</dt>
              <dd className="type-price ps-tabular mt-1 text-2xl text-[#e5d5be]">
                {lowestPriceCents !== null
                  ? formatEuroCents(lowestPriceCents)
                  : t("statsOnRequest")}
              </dd>
            </div>
            <div>
              <dt className="type-kicker text-[10px] text-[#d6cab9]/75">{t("statsRadius")}</dt>
              <dd className="type-numeric ps-tabular mt-1 font-serif text-2xl text-[#faf8f4]">
                {region.radiusKm} km
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Curated quick-facility internal link strip */}
      <div className="border-b border-border bg-surface/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-kicker mr-1 text-[10px] text-ink-muted">
              {t("quickFilterHeading", { region: region.name })}
            </span>
            {region.recommendedFacilities.map((facilitySlug) => (
              <Link
                key={facilitySlug}
                href={`/zoeken?q=${regionQueryParam}&facilities=${facilitySlug}`}
                className="rounded-full border border-border bg-surface-elevated px-3.5 py-1 text-xs font-medium text-charcoal transition-colors hover:border-border-bronze hover:bg-bronze-soft/50"
              >
                {resolveFacilityLabel(facilitySlug)}
              </Link>
            ))}
          </div>

          <Link
            href={`/zoeken?q=${regionQueryParam}`}
            className="text-xs font-medium text-bronze transition-colors hover:text-charcoal"
          >
            {t("quickFilterAllInRegion", { region: region.name })} →
          </Link>
        </div>
      </div>

      {/* Venue listings section */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mb-9 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-2">
            <p className="type-kicker text-bronze">{t("listingsKicker")}</p>
            <h2 className="type-heading text-3xl text-charcoal sm:text-[2.15rem]">
              {t("listingsHeading", { region: region.name })}
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              {t("listingsSubheading", { radius: region.radiusKm, region: region.name })}
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href={`/zoeken?q=${regionQueryParam}`}>{t("listingsMapLink")}</Link>
          </Button>
        </div>

        {results.length === 0 ? (
          <div className="space-y-12">
            <Card className="border-border bg-surface/50">
              <CardHeader className="max-w-2xl space-y-2">
                <CardTitle className="text-2xl">
                  {t("emptyTitle", { radius: region.radiusKm, region: region.name })}
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed">
                  {t("emptyBody", { province: region.province })}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-3">
                <Button asChild variant="charcoal">
                  <Link href="/zoeken">{t("emptyAllLocationsCta")}</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/partner/onboarding">{t("emptyPartnerCta")}</Link>
                </Button>
              </CardContent>
            </Card>

            {fallbackLocations.length > 0 ? (
              <div className="space-y-6">
                <div className="space-y-1">
                  <h3 className="type-heading text-2xl text-charcoal">{t("fallbackHeading")}</h3>
                  <p className="text-sm text-ink-muted">{t("fallbackSubheading")}</p>
                </div>
                <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                  {fallbackLocations.map((loc) => (
                    <RegionVenueCard key={loc.id} location={loc} labels={cardLabels} />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {results.map((loc, idx) => (
              <RegionVenueCard
                key={loc.id}
                location={loc}
                labels={cardLabels}
                priority={idx < 3}
              />
            ))}
          </div>
        )}
      </section>

      {/* Editorial regional wellness guide & numbered dossier */}
      <section className="ps-band-atmosphere border-y border-border">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:items-start">
          <article className="space-y-5 lg:col-span-7">
            <div className="type-kicker inline-flex items-center gap-3 text-bronze">
              <span className="h-px w-6 bg-bronze" aria-hidden="true" />
              <span>{t("editorialKicker")}</span>
            </div>

            <h2 className="type-heading text-3xl text-charcoal sm:text-[2.15rem]">
              {copy.editorialHeading}
            </h2>

            <p className="type-lead text-base text-charcoal-soft">{copy.editorialLead}</p>
            <p className="text-sm leading-relaxed text-ink-muted">{copy.editorialBody}</p>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-3 text-sm font-medium">
              <Link
                href="/hoe-werkt-het"
                className="group inline-flex items-center gap-1.5 text-charcoal underline decoration-bronze/60 underline-offset-4 transition-colors hover:text-bronze"
              >
                <span>{t("howItWorksLink")}</span>
                <span className="ps-arrow-glide" aria-hidden="true">→</span>
              </Link>
              <Link
                href="/cadeaubon"
                className="group inline-flex items-center gap-1.5 text-charcoal underline decoration-bronze/60 underline-offset-4 transition-colors hover:text-bronze"
              >
                <span>{t("giftVoucherLink")}</span>
                <span className="ps-arrow-glide" aria-hidden="true">→</span>
              </Link>
            </div>
          </article>

          <aside className="rounded-2xl border border-border bg-surface-elevated p-6 shadow-sm sm:p-7 lg:col-span-5">
            <h3 className="type-kicker text-bronze">
              {t("highlightsHeading", { region: region.name })}
            </h3>

            <ol className="mt-5 divide-y divide-border/70">
              {copy.highlights.map((item, idx) => (
                <li key={item.title} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                  <span className="type-editorial-italic type-numeric ps-tabular shrink-0 text-2xl leading-none text-bronze">
                    0{idx + 1}
                  </span>
                  <div className="space-y-1">
                    <p className="font-serif text-lg leading-snug text-charcoal">{item.title}</p>
                    <p className="text-xs leading-relaxed text-ink-muted">{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-6 border-t border-border/80 pt-5">
              <p className="type-kicker text-[10px] text-ink-muted">{t("guaranteesHeading")}</p>
              <ul className="mt-3 space-y-2 text-xs text-charcoal-soft">
                <li className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4a6b57]" aria-hidden="true" />
                  <span>{t("guaranteeLive")}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bronze" aria-hidden="true" />
                  <span>{t("guaranteeAllIn")}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-charcoal" aria-hidden="true" />
                  <span>{t("guaranteeBuffer")}</span>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </section>

      {/* Accessible FAQ section mirrored in FAQPage JSON-LD */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <p className="type-kicker text-bronze">{t("faqKicker")}</p>
            <h2 className="type-heading text-3xl text-charcoal">
              {t("faqHeading", { region: region.name })}
            </h2>
            <p className="text-sm leading-relaxed text-ink-muted">
              {t("faqSubheading", { region: region.name })}
            </p>
          </div>

          <div className="divide-y divide-border border-y border-border lg:col-span-8">
            {copy.faqs.map((faq) => (
              <details key={faq.question} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-serif text-lg text-charcoal transition-colors hover:text-bronze">
                  <span>{faq.question}</span>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface/70 font-sans text-sm text-charcoal transition-transform duration-200 group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
                  {faq.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Internal linking network: curated nearby regions + full Dutch directory */}
      <section className="ps-band-atmosphere border-t border-border">
        <div className="mx-auto max-w-6xl space-y-12 px-4 py-16 sm:px-6">
          {relatedRegions.length > 0 ? (
            <div className="space-y-6">
              <div className="space-y-2">
                <p className="type-kicker text-bronze">{t("nearbyKicker")}</p>
                <h2 className="type-heading text-2xl text-charcoal sm:text-3xl">
                  {t("nearbyHeading")}
                </h2>
              </div>

              <div className="grid gap-5 md:grid-cols-3">
                {relatedRegions.map((related) => {
                  const relatedCopy = getLocalizedRegionContent(related, safeLocale);
                  return (
                    <Link
                      key={related.slug}
                      href={`/regio/${related.slug}`}
                      className="ps-card-interactive group flex flex-col justify-between rounded-2xl border border-border bg-surface-elevated p-6 shadow-xs"
                    >
                      <div className="space-y-2">
                        <p className="type-kicker ps-tabular text-[10px] text-ink-muted">
                          {related.province} · {related.radiusKm} km
                        </p>
                        <h3 className="font-serif text-2xl text-charcoal transition-colors group-hover:text-bronze">
                          {t("regionLinkPrefix")} {related.name}
                        </h3>
                        <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">
                          {relatedCopy.intro}
                        </p>
                      </div>
                      <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-charcoal transition-colors group-hover:text-bronze">
                        <span>{t("exploreRegionCta")}</span>
                        <span className="ps-arrow-glide" aria-hidden="true">→</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="border-t border-border/80 pt-8">
            <h2 className="font-serif text-xl text-charcoal">{t("allRegionsHeading")}</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {DUTCH_SEO_REGIONS.map((r) => {
                const isCurrent = r.slug === region.slug;
                return (
                  <Link
                    key={r.slug}
                    href={`/regio/${r.slug}`}
                    aria-current={isCurrent ? "page" : undefined}
                    className={
                      isCurrent
                        ? "inline-flex min-h-[44px] items-center rounded-full border border-charcoal bg-charcoal px-4 text-xs font-medium text-[#faf8f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-[36px]"
                        : "inline-flex min-h-[44px] items-center rounded-full border border-border bg-surface-elevated px-4 text-xs font-medium text-charcoal transition-colors hover:border-border-bronze hover:bg-bronze-soft/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-[36px]"
                    }
                  >
                    {t("regionLinkPrefix")} {r.name}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
