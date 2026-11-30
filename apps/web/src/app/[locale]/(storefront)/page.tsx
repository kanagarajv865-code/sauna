import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Badge,
  Button,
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
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import {
  AtmosphereArtwork,
  type AtmosphereSlug,
} from "@/components/storefront/atmosphere-artwork";
import {
  BookingRitualShowcase,
  type RitualStepItem,
} from "@/components/storefront/booking-ritual-showcase";
import { HeroBackdrop } from "@/components/storefront/hero-backdrop";
import { HeroSearchForm } from "@/components/storefront/hero-search-form";
import { Reveal } from "@/components/storefront/reveal";
import { VenueVisual } from "@/components/storefront/venue-visual";
import {
  getFacilityLabel,
  searchPublicLocations,
  type PublicLocationCard,
} from "@/lib/storefront";
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  DUTCH_SEO_REGIONS,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const HERO_QUICK_FACILITIES: readonly AtmosphereSlug[] = [
  "finse_sauna",
  "jacuzzi",
  "zwembad",
  "overnachting",
  "buiten",
] as const;

const FEATURED_REGIONS = [
  { slug: "amsterdam", name: "Amsterdam" },
  { slug: "utrecht", name: "Utrecht" },
  { slug: "rotterdam", name: "Rotterdam" },
  { slug: "eindhoven", name: "Eindhoven" },
  { slug: "veluwe", name: "Veluwe" },
  { slug: "zuid-holland", name: "Zuid-Holland" },
] as const;

const FEATURED_REGION_SLUGS = new Set<string>(FEATURED_REGIONS.map((r) => r.slug));
const OTHER_REGIONS = DUTCH_SEO_REGIONS.filter((r) => !FEATURED_REGION_SLUGS.has(r.slug));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const [brand, home] = await Promise.all([
    getTranslations({ locale: activeLocale, namespace: "brand" }),
    getTranslations({ locale: activeLocale, namespace: "home" }),
  ]);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, "/");

  return {
    title: `${brand("name")} — ${brand("tagline")}`,
    description: home("heroSubtitle"),
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/"),
    },
    openGraph: {
      title: `${brand("name")} — ${brand("tagline")}`,
      description: home("heroSubtitle"),
      url: canonical,
      siteName: brand("name"),
      type: "website",
    },
  };
}

export default async function StorefrontHomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }
  const [brand, home, facilitiesT, searchResult] = await Promise.all([
    getTranslations("brand"),
    getTranslations("home"),
    getTranslations("facilities"),
    searchPublicLocations({ sort: "recommended" }),
  ]);

  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL;
  const orgJsonLd = buildOrganizationJsonLd(baseUrl);
  const webSiteJsonLd = buildWebSiteJsonLd(baseUrl, locale);

  const getLocalizedFacility = (slug: string) =>
    facilitiesT.has(slug) ? facilitiesT(slug) : getFacilityLabel(slug);

  const todayAmsterdam = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);
  const featured = searchResult.locations.slice(0, 6);
  const useSpotlightLayout = featured.length === 1 || featured.length === 4;
  const spotlightLocation: PublicLocationCard | null = useSpotlightLayout
    ? (featured[0] ?? null)
    : null;
  const gridLocations: PublicLocationCard[] = useSpotlightLayout
    ? featured.slice(1)
    : featured;

  const heroTitleParts = home("heroTitle").split(" — ");
  const heroLeadPhrase = heroTitleParts[0] ?? home("heroTitle");
  const heroAccentPhrase =
    heroTitleParts.length > 1 ? heroTitleParts.slice(1).join(" — ") : null;

  const ritualSteps: readonly [RitualStepItem, RitualStepItem, RitualStepItem] = [
    {
      id: "availability",
      number: "01",
      title: home("pillar1Title"),
      body: home("pillar1Body"),
      panelKicker: home("ritualPanels.step1Kicker"),
      panelTitle: home("ritualPanels.step1Title"),
      panelSubtitle: home("ritualPanels.step1Subtitle"),
      highlights: [
        home("ritualPanels.step1Highlight1"),
        home("ritualPanels.step1Highlight2"),
        home("ritualPanels.step1Highlight3"),
      ],
      metricLabel: home("ritualPanels.step1MetricLabel"),
      metricValue: home("ritualPanels.step1MetricValue"),
    },
    {
      id: "pricing",
      number: "02",
      title: home("pillar2Title"),
      body: home("pillar2Body"),
      panelKicker: home("ritualPanels.step2Kicker"),
      panelTitle: home("ritualPanels.step2Title"),
      panelSubtitle: home("ritualPanels.step2Subtitle"),
      highlights: [
        home("ritualPanels.step2Highlight1"),
        home("ritualPanels.step2Highlight2"),
        home("ritualPanels.step2Highlight3"),
      ],
      metricLabel: home("ritualPanels.step2MetricLabel"),
      metricValue: home("ritualPanels.step2MetricValue"),
    },
    {
      id: "hygiene",
      number: "03",
      title: home("pillar3Title"),
      body: home("pillar3Body"),
      panelKicker: home("ritualPanels.step3Kicker"),
      panelTitle: home("ritualPanels.step3Title"),
      panelSubtitle: home("ritualPanels.step3Subtitle"),
      highlights: [
        home("ritualPanels.step3Highlight1"),
        home("ritualPanels.step3Highlight2"),
        home("ritualPanels.step3Highlight3"),
      ],
      metricLabel: home("ritualPanels.step3MetricLabel"),
      metricValue: home("ritualPanels.step3MetricValue"),
    },
  ];

  return (
    <div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(orgJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(webSiteJsonLd) }}
      />

      {/* =====================================================================
       * FIRST VIEWPORT: Full-bleed architectural EigenSauna sanctuary hero
       * One cohesive visual composition, zero card spam, brand-first Dutch CTA
       * ===================================================================== */}
      <section className="relative isolate flex min-h-[560px] w-full flex-col justify-between overflow-hidden bg-[#161310] text-[#faf8f4] sm:min-h-[650px] lg:min-h-[min(calc(100svh-5rem),780px)]">
        <HeroBackdrop />

        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 pb-10 pt-10 sm:px-6 sm:pb-12 sm:pt-16 md:pb-14 md:pt-20">
          <div className="max-w-3xl">
            <div className="es-hero-enter es-hero-enter-1 type-kicker inline-flex items-center gap-2.5 text-[11px] font-medium text-[#e5d5be] sm:gap-3">
              <span className="h-px w-6 shrink-0 bg-bronze sm:w-8" aria-hidden="true" />
              <span>{home("eyebrow")}</span>
            </div>

            <h1 className="es-hero-enter es-hero-enter-2 type-display mt-4 text-[2rem] font-normal leading-[1.07] tracking-[-0.024em] text-[#faf8f4] min-[390px]:text-4xl sm:mt-5 sm:text-5xl lg:text-[3.85rem]">
              {heroLeadPhrase}
              {heroAccentPhrase ? (
                <>
                  {" "}
                  <span className="type-editorial-italic text-[#e5d5be]">
                    — {heroAccentPhrase}
                  </span>
                </>
              ) : null}
            </h1>

            <p className="es-hero-enter es-hero-enter-3 type-lead mt-4 max-w-2xl text-[15px] leading-relaxed text-[#f0e8dc] sm:mt-5 sm:text-lg">
              {home("heroSubtitle")}
            </p>
          </div>

          <div className="es-hero-enter es-hero-enter-4 mt-7 max-w-5xl sm:mt-11">
            <HeroSearchForm
              placeLabel={home("searchPlaceLabel")}
              placePlaceholder={home("searchPlacePlaceholder")}
              clearPlaceLabel={home("clearPlaceAriaLabel")}
              dateLabel={home("searchDateLabel")}
              guestsLabel={home("searchGuestsLabel")}
              guestSingular={home("guestSingular")}
              guestPlural={home("guestPlural")}
              ctaLabel={brand("mainCta")}
              defaultDate={todayAmsterdam}
            />

            <div className="mt-4 flex flex-col gap-3 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="no-scrollbar -mx-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
                <Link
                  href="/zoeken?available_today=true"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[#d4b48c]/65 bg-[#7c5b34]/45 px-4 text-xs font-medium text-[#faf8f4] backdrop-blur-sm transition-colors hover:bg-[#7c5b34]/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191613] sm:min-h-[36px] sm:px-3.5"
                >
                  <span className="ps-live-dot text-[#7db592]" aria-hidden="true" />
                  {home("availableTodayCta")}
                </Link>

                {HERO_QUICK_FACILITIES.map((slug) => (
                  <Link
                    key={slug}
                    href={`/zoeken?facilities=${slug}`}
                    className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[#faf8f4]/22 bg-[#faf8f4]/[0.09] px-4 text-xs text-[#f4ede2] backdrop-blur-sm transition-colors hover:border-[#d4b48c]/60 hover:bg-[#faf8f4]/18 hover:text-[#faf8f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191613] sm:min-h-[36px] sm:px-3.5"
                  >
                    {home(`quickFacilities.${slug}`)}
                  </Link>
                ))}
              </div>

              <Link
                href="/zoeken"
                className="group inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-sm text-xs font-medium tracking-wide text-[#e5d5be] transition-colors hover:text-[#faf8f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191613] sm:min-h-0"
              >
                <span>{home("browseAllLink")}</span>
                <span aria-hidden="true" className="ps-arrow-glide">
                  →
                </span>
              </Link>
            </div>
          </div>
        </div>

        {/* Calm architectural trust band anchored to the lower horizon */}
        <div className="border-t border-[#faf8f4]/12 bg-[#14110e]/70 backdrop-blur-sm">
          <div className="mx-auto grid max-w-6xl divide-y divide-[#faf8f4]/10 px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-6">
            <div className="flex items-start gap-3 py-4 sm:pr-6">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#7db592]"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-[#faf8f4]">
                  {home("trustBar.availabilityTitle")}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#e5d9c8]">
                  {home("trustBar.availabilityBody")}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 py-4 sm:px-6">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#d4b48c]"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-[#faf8f4]">
                  {home("trustBar.pricingTitle")}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#e5d9c8]">
                  {home("trustBar.pricingBody")}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 py-4 sm:pl-6">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#d4b48c]"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-[#faf8f4]">
                  {home("trustBar.hygieneTitle")}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#e5d9c8]">
                  {home("trustBar.hygieneBody")}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 1: Curated Wellness Atmospheres ("Ontdek op sfeer")
       * ===================================================================== */}
      <section className="border-b border-border/75 bg-canvas">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <Reveal>
            <div className="max-w-2xl space-y-2.5">
              <p className="type-kicker text-bronze-ink">
                {home("atmospheres.kicker")}
              </p>
              <h2 className="type-heading text-3xl font-normal text-charcoal sm:text-[2.15rem]">
                {home("atmospheres.heading")}
              </h2>
              <p className="type-lead text-sm text-ink-muted sm:text-base">
                {home("atmospheres.subheading")}
              </p>
            </div>
          </Reveal>

          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {HERO_QUICK_FACILITIES.map((slug, idx) => (
              <Reveal key={slug} delayMs={idx * 65}>
                <Link
                  href={`/zoeken?facilities=${slug}`}
                  className="ps-card-interactive group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-[var(--ps-shadow-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                >
                  <div className="overflow-hidden">
                    <AtmosphereArtwork
                      slug={slug}
                      className="ps-media-drift h-32 w-full"
                    />
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h3 className="font-serif text-lg font-medium text-charcoal transition-colors group-hover:text-bronze">
                        {home(`atmospheres.items.${slug}.title`)}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                        {home(`atmospheres.items.${slug}.blurb`)}
                      </p>
                    </div>
                    <span
                      aria-hidden="true"
                      className="ps-arrow-glide mt-3 inline-flex items-center text-xs font-medium text-bronze-ink"
                    >
                      →
                    </span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 2: Featured Private Saunas (Balanced Spotlight + Grid)
       * ===================================================================== */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <Reveal>
          <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-xl space-y-2">
              <p className="type-kicker text-bronze-ink">
                {home("featuredKicker")}
              </p>
              <h2 className="type-heading text-3xl font-normal text-charcoal sm:text-4xl">
                {home("featuredHeading")}
              </h2>
              <p className="type-lead text-sm text-ink-muted sm:text-base">
                {home("featuredSubheading")}
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/zoeken">{home("viewAllLocations")}</Link>
            </Button>
          </div>
        </Reveal>

        {featured.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-ink-muted">
              {home("featuredEmpty")}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {spotlightLocation ? (
              <Reveal>
                <Card className="ps-card-interactive group overflow-hidden">
                  <div className="grid lg:grid-cols-[1.2fr_1fr]">
                    <Link
                      href={`/sauna/${spotlightLocation.slug}`}
                      tabIndex={-1}
                      aria-hidden="true"
                      className="block overflow-hidden"
                    >
                      <VenueVisual
                        slug={spotlightLocation.slug}
                        label={spotlightLocation.name}
                        imageUrl={spotlightLocation.coverImageUrl}
                        priority
                        sizes="(min-width: 1024px) 620px, 100vw"
                        className="ps-media-drift aspect-[16/10] w-full lg:aspect-auto lg:h-full lg:min-h-[340px]"
                      />
                    </Link>

                    <div className="flex flex-col justify-between p-6 sm:p-8">
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge tone="bronze" className="type-kicker text-[10px]">
                            {home("featuredSpotlightTag")}
                          </Badge>
                          {spotlightLocation.reviewCount > 0 ? (
                            <Badge
                              tone="sage"
                              className="type-numeric ps-tabular"
                              aria-label={`Beoordeling ${spotlightLocation.ratingAvg.toFixed(1)} van 5 op basis van ${spotlightLocation.reviewCount} reviews`}
                            >
                              <span aria-hidden="true">★</span>{" "}
                              {spotlightLocation.ratingAvg.toFixed(1)} (
                              {spotlightLocation.reviewCount})
                            </Badge>
                          ) : (
                            <Badge tone="sand">{home("featuredNewBadge")}</Badge>
                          )}
                        </div>

                        <div className="space-y-2">
                          <p className="text-xs text-ink-muted">
                            {spotlightLocation.city}
                            {spotlightLocation.province
                              ? `, ${spotlightLocation.province}`
                              : ""}{" "}
                            · {spotlightLocation.suiteCount}{" "}
                            {spotlightLocation.suiteCount === 1
                              ? home("featuredSuiteSingular")
                              : home("featuredSuitePlural")}{" "}
                            ·{" "}
                            {home("featuredMaxGuests", {
                              count: spotlightLocation.maxGuests,
                            })}
                          </p>
                          <h3 className="type-heading text-2xl font-normal text-charcoal sm:text-[1.85rem]">
                            <Link
                              href={`/sauna/${spotlightLocation.slug}`}
                              className="rounded-sm transition-colors hover:text-bronze focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2"
                            >
                              {spotlightLocation.name}
                            </Link>
                          </h3>
                          {spotlightLocation.summary ? (
                            <p className="text-sm leading-relaxed text-ink-muted">
                              {spotlightLocation.summary}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {spotlightLocation.facilities.slice(0, 5).map((slug) => (
                            <span
                              key={slug}
                              className="rounded-full border border-border/70 bg-surface/80 px-2.5 py-0.5 text-[11px] font-medium text-charcoal-soft"
                            >
                              {getLocalizedFacility(slug)}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-6 flex items-end justify-between gap-4 border-t border-border/75 pt-5">
                        <div>
                          <p className="type-kicker text-[0.65rem] text-ink-muted">
                            {home("featuredFromLabel")}
                          </p>
                          <p className="type-price ps-tabular text-3xl font-normal text-charcoal">
                            {formatEuroCents(spotlightLocation.minPriceCents)}
                          </p>
                        </div>
                        <Button asChild size="md" variant="charcoal">
                          <Link href={`/sauna/${spotlightLocation.slug}`}>
                            {home("featuredViewSuites")}
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              </Reveal>
            ) : null}

            {gridLocations.length > 0 ? (
              <div
                className={`grid gap-6 ${
                  gridLocations.length === 2
                    ? "md:grid-cols-2"
                    : "md:grid-cols-2 lg:grid-cols-3"
                }`}
              >
                {gridLocations.map((loc, idx) => (
                  <Reveal key={loc.id} delayMs={idx * 70}>
                    <Card className="ps-card-interactive group flex h-full flex-col overflow-hidden">
                      <Link
                        href={`/sauna/${loc.slug}`}
                        className="block overflow-hidden"
                      >
                        <VenueVisual
                          slug={loc.slug}
                          label={loc.name}
                          imageUrl={loc.coverImageUrl}
                          className="ps-media-drift h-52 w-full"
                        />
                      </Link>
                      <CardHeader className="flex-1 space-y-2 pb-3">
                        <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                          <span className="truncate">
                            {loc.city}
                            {loc.province ? `, ${loc.province}` : ""} ·{" "}
                            {loc.suiteCount}{" "}
                            {loc.suiteCount === 1
                              ? home("featuredSuiteSingular")
                              : home("featuredSuitePlural")}
                          </span>
                          {loc.reviewCount > 0 ? (
                            <Badge tone="sage" className="type-numeric ps-tabular shrink-0">
                              ★ {loc.ratingAvg.toFixed(1)} ({loc.reviewCount})
                            </Badge>
                          ) : (
                            <Badge tone="sand" className="shrink-0">
                              {home("featuredNewBadge")}
                            </Badge>
                          )}
                        </div>
                        <CardTitle className="text-[1.35rem]">
                          <Link
                            href={`/sauna/${loc.slug}`}
                            className="transition-colors hover:text-bronze"
                          >
                            {loc.name}
                          </Link>
                        </CardTitle>
                        {loc.summary ? (
                          <CardDescription className="line-clamp-2">
                            {loc.summary}
                          </CardDescription>
                        ) : null}
                        <div className="flex flex-wrap gap-1.5 pt-2">
                          {loc.facilities.slice(0, 4).map((slug) => (
                            <span
                              key={slug}
                              className="rounded-full border border-border/70 bg-surface/80 px-2.5 py-0.5 text-[11px] font-medium text-charcoal-soft"
                            >
                              {getLocalizedFacility(slug)}
                            </span>
                          ))}
                        </div>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between gap-3 border-t border-border/70 pt-4">
                        <div className="min-w-0">
                          <p className="type-kicker text-[0.65rem] text-ink-muted">
                            {home("featuredFromLabel")}
                          </p>
                          <p className="type-price ps-tabular text-2xl font-normal text-charcoal">
                            {formatEuroCents(loc.minPriceCents)}
                          </p>
                        </div>
                        <Button asChild size="md" variant="charcoal" className="min-h-[44px] shrink-0">
                          <Link href={`/sauna/${loc.slug}`}>
                            {home("featuredViewTimes")}
                          </Link>
                        </Button>
                      </CardContent>
                    </Card>
                  </Reveal>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* =====================================================================
       * SECTION 3: Interactive EigenSauna Standard & Booking Ritual (Motion #3)
       * ===================================================================== */}
      <section className="cv-auto ps-band-atmosphere border-y border-border">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal>
            <BookingRitualShowcase
              kicker={home("pillarsKicker")}
              heading={home("pillarsHeading")}
              subheading={home("pillarsSubheading")}
              steps={ritualSteps}
              howItWorksCta={home("ritualHowItWorksCta")}
            />
          </Reveal>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 4: Regional Discovery ("Ontdek per regio")
       * ===================================================================== */}
      <section className="cv-auto mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <Reveal>
          <div className="max-w-2xl space-y-2">
            <p className="type-kicker text-bronze-ink">{home("citiesKicker")}</p>
            <h2 className="type-heading text-3xl font-normal text-charcoal sm:text-4xl">
              {home("citiesHeading")}
            </h2>
            <p className="type-lead text-sm text-ink-muted sm:text-base">
              {home("citiesSubheading")}
            </p>
          </div>
        </Reveal>

        <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURED_REGIONS.map((region, idx) => (
            <Reveal key={region.slug} delayMs={idx * 55}>
              <Link
                href={`/regio/${region.slug}`}
                className="ps-card-interactive group flex h-full flex-col justify-between rounded-2xl border border-border bg-surface-elevated p-6 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
              >
                <div>
                  <p className="type-kicker text-[10px] text-bronze-ink">
                    {home(`cities.${region.slug}.province`)}
                  </p>
                  <h3 className="mt-1.5 font-serif text-2xl font-normal text-charcoal transition-colors group-hover:text-bronze">
                    {region.name}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                    {home(`cities.${region.slug}.blurb`)}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-border/60 pt-3.5 text-xs font-medium text-charcoal-soft group-hover:text-bronze-ink">
                  <span>{home("citiesBrowseRegion")}</span>
                  <span aria-hidden="true" className="ps-arrow-glide text-bronze">
                    →
                  </span>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>

        {OTHER_REGIONS.length > 0 ? (
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-ink-muted">
              {home("moreRegionsLabel")}:
            </span>
            {OTHER_REGIONS.map((region) => (
              <Link
                key={region.slug}
                href={`/regio/${region.slug}`}
                className="rounded-full border border-border bg-surface-elevated px-3.5 py-1 text-xs font-medium text-charcoal transition-colors hover:border-border-bronze hover:bg-bronze-soft/50"
              >
                {region.name}
              </Link>
            ))}
          </div>
        ) : null}
      </section>

      {/* =====================================================================
       * SECTION 5: Editorial Dual Invitation (Gift Voucher & Partner Hosts)
       * ===================================================================== */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <Reveal>
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Gift voucher invitation — dark smoked cedar & warm bronze */}
            <div className="relative overflow-hidden rounded-3xl border border-[#342c24] bg-[#1a1612] p-8 text-[#faf8f4] sm:p-10 lg:col-span-7">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-24 -right-20 h-72 w-72 rounded-full"
                style={{
                  background:
                    "radial-gradient(circle, rgba(199,165,124,0.24) 0%, rgba(199,165,124,0) 70%)",
                }}
              />
              <div className="relative flex h-full flex-col justify-between gap-8">
                <div className="max-w-lg space-y-3">
                  <p className="type-kicker text-[11px] text-[#e5d5be]">
                    {home("invitations.voucherKicker")}
                  </p>
                  <h2 className="type-heading text-3xl font-normal text-[#faf8f4] sm:text-[2.15rem]">
                    {home("invitations.voucherTitle")}
                  </h2>
                  <p className="type-lead text-sm text-[#ddd2c3]/88 sm:text-base">
                    {home("invitations.voucherBody")}
                  </p>
                </div>

                <div>
                  <Button asChild size="md" variant="primary">
                    <Link href="/cadeaubon">{home("invitations.voucherCta")}</Link>
                  </Button>
                </div>
              </div>
            </div>

            {/* Partner host invitation — warm honed travertine */}
            <div className="flex flex-col justify-between gap-8 rounded-3xl border border-border bg-surface p-8 sm:p-10 lg:col-span-5">
              <div className="space-y-3">
                <p className="type-kicker text-[11px] text-bronze-ink">
                  {home("invitations.partnerKicker")}
                </p>
                <h2 className="type-heading text-2xl font-normal text-charcoal sm:text-[1.85rem]">
                  {home("invitations.partnerTitle")}
                </h2>
                <p className="type-lead text-sm text-ink-muted">
                  {home("invitations.partnerBody")}
                </p>
              </div>

              <div>
                <Button asChild size="md" variant="charcoal">
                  <Link href="/partner-worden">
                    {home("invitations.partnerCta")}
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
