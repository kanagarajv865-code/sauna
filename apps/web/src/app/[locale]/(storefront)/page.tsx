import { getTranslations } from "next-intl/server";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { EUROPE_AMSTERDAM_TZ, formatEuroCents, utcToLocalDateString } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { HeroBackdrop } from "@/components/storefront/hero-backdrop";
import { HeroSearchForm } from "@/components/storefront/hero-search-form";
import { VenueVisual } from "@/components/storefront/venue-visual";
import {
  getFacilityLabel,
  searchPublicLocations,
} from "@/lib/storefront";

export const dynamic = "force-dynamic";

const HERO_QUICK_FACILITIES = [
  "finse_sauna",
  "jacuzzi",
  "zwembad",
  "overnachting",
  "buiten",
] as const;

const FEATURED_CITIES = [
  { name: "Amsterdam", blurb: "Grachtengordel & stadsstudio's" },
  { name: "Utrecht", blurb: "Centraal gelegen rust & cederhout" },
  { name: "Rotterdam", blurb: "Moderne privé spa's & buitentuin" },
  { name: "Eindhoven", blurb: "Sfeervol & scherp geprijsd" },
];

export default async function StorefrontHomePage() {
  const [brand, home, searchResult] = await Promise.all([
    getTranslations("brand"),
    getTranslations("home"),
    searchPublicLocations({ sort: "recommended" }),
  ]);

  const todayAmsterdam = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);
  const featured = searchResult.locations.slice(0, 6);
  const heroTitleParts = home("heroTitle").split(" — ");
  const heroLeadPhrase = heroTitleParts[0] ?? home("heroTitle");
  const heroAccentPhrase = heroTitleParts.length > 1 ? heroTitleParts.slice(1).join(" — ") : null;

  return (
    <div>
      <section className="relative isolate flex min-h-[580px] w-full flex-col justify-between overflow-hidden bg-[#191613] text-[#faf8f4] sm:min-h-[630px] lg:min-h-[680px]">
        <HeroBackdrop />

        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 pb-12 pt-14 sm:px-6 sm:pt-16 md:pb-14 md:pt-20">
          <div className="max-w-3xl">
            <div className="ps-reveal type-kicker inline-flex items-center gap-3 text-[11px] font-medium text-[#e5d5be]">
              <span className="h-px w-7 bg-bronze" aria-hidden="true" />
              <span>{home("eyebrow")}</span>
            </div>

            <h1 className="ps-reveal ps-reveal-delay-1 type-display mt-5 text-4xl font-normal leading-[1.08] tracking-[-0.02em] text-[#faf8f4] sm:text-5xl lg:text-[3.75rem]">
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

            <p className="ps-reveal ps-reveal-delay-2 type-lead mt-5 max-w-2xl text-base leading-relaxed text-[#e6ddd0]/90 sm:text-lg">
              {home("heroSubtitle")}
            </p>
          </div>

          <div className="ps-reveal ps-reveal-delay-3 mt-9 max-w-5xl sm:mt-11">
            <HeroSearchForm
              placeLabel={home("searchPlaceLabel")}
              placePlaceholder={home("searchPlacePlaceholder")}
              dateLabel={home("searchDateLabel")}
              guestsLabel={home("searchGuestsLabel")}
              guestSingular={home("guestSingular")}
              guestPlural={home("guestPlural")}
              ctaLabel={brand("mainCta")}
              defaultDate={todayAmsterdam}
            />

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/zoeken?available_today=true"
                  className="inline-flex items-center gap-2 rounded-full border border-[#d4b48c]/55 bg-[#9a7448]/25 px-3.5 py-1.5 text-xs font-medium text-[#faf8f4] backdrop-blur-sm transition-colors hover:bg-[#9a7448]/45"
                >
                  <span className="ps-live-dot text-[#7db592]" aria-hidden="true" />
                  {home("availableTodayCta")}
                </Link>

                {HERO_QUICK_FACILITIES.map((slug) => (
                  <Link
                    key={slug}
                    href={`/zoeken?facilities=${slug}`}
                    className="rounded-full border border-[#faf8f4]/18 bg-[#faf8f4]/[0.07] px-3.5 py-1.5 text-xs text-[#efe7db] backdrop-blur-sm transition-colors hover:border-[#d4b48c]/60 hover:bg-[#faf8f4]/15 hover:text-[#faf8f4]"
                  >
                    {home(`quickFacilities.${slug}`)}
                  </Link>
                ))}
              </div>

              <Link
                href="/zoeken"
                className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-[#e5d5be] transition-colors hover:text-[#faf8f4]"
              >
                <span>{home("browseAllLink")}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Calm architectural trust band anchored to the lower horizon */}
        <div className="border-t border-[#faf8f4]/12 bg-[#14110e]/55 backdrop-blur-sm">
          <div className="mx-auto grid max-w-6xl gap-4 px-4 py-4 sm:grid-cols-3 sm:gap-6 sm:px-6">
            <div className="flex items-start gap-3">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bronze"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-[#faf8f4]">
                  {home("trustBar.availabilityTitle")}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#d6cab9]/80">
                  {home("trustBar.availabilityBody")}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bronze"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-[#faf8f4]">
                  {home("trustBar.pricingTitle")}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#d6cab9]/80">
                  {home("trustBar.pricingBody")}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bronze"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-[#faf8f4]">
                  {home("trustBar.hygieneTitle")}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#d6cab9]/80">
                  {home("trustBar.hygieneBody")}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl space-y-2">
            <h2 className="font-serif text-3xl text-charcoal">{home("featuredHeading")}</h2>
            <p className="text-sm text-ink-muted">{home("featuredSubheading")}</p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/zoeken">{home("viewAllLocations")}</Link>
          </Button>
        </div>

        {featured.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-sm text-ink-muted">
              Er zijn momenteel nog geen actieve locaties gepubliceerd.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {featured.map((loc) => (
              <Card
                key={loc.id}
                className="ps-card-interactive group flex flex-col overflow-hidden"
              >
                <Link href={`/sauna/${loc.slug}`} className="block overflow-hidden">
                  <VenueVisual
                    slug={loc.slug}
                    label={loc.name}
                    imageUrl={loc.coverImageUrl}
                    className="ps-media-drift h-48 w-full"
                  />
                </Link>
                <CardHeader className="flex-1 space-y-2 pb-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>
                      {loc.city}
                      {loc.province ? `, ${loc.province}` : ""}
                    </span>
                    {loc.reviewCount > 0 ? (
                      <Badge tone="sage" className="type-numeric ps-tabular">
                        ★ {loc.ratingAvg.toFixed(1)} ({loc.reviewCount})
                      </Badge>
                    ) : (
                      <Badge tone="sand">Nieuw</Badge>
                    )}
                  </div>
                  <CardTitle className="text-[1.35rem]">
                    <Link href={`/sauna/${loc.slug}`} className="transition-colors hover:text-bronze">
                      {loc.name}
                    </Link>
                  </CardTitle>
                  {loc.summary ? (
                    <CardDescription className="line-clamp-2">{loc.summary}</CardDescription>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {loc.facilities.slice(0, 4).map((slug) => (
                      <span
                        key={slug}
                        className="rounded-full border border-border/70 bg-surface/80 px-2.5 py-0.5 text-[11px] font-medium text-charcoal-soft"
                      >
                        {getFacilityLabel(slug)}
                      </span>
                    ))}
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between border-t border-border/70 pt-4">
                  <div>
                    <p className="type-kicker text-[0.65rem] text-ink-muted">
                      Vanaf (incl. BTW)
                    </p>
                    <p className="type-price ps-tabular text-2xl font-normal text-charcoal">
                      {formatEuroCents(loc.minPriceCents)}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="charcoal">
                    <Link href={`/sauna/${loc.slug}`}>Bekijk tijden</Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="ps-band-atmosphere border-y border-border">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="font-serif text-2xl text-charcoal">{home("citiesHeading")}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_CITIES.map((city) => (
              <Link
                key={city.name}
                href={`/zoeken?city=${encodeURIComponent(city.name)}`}
                className="ps-card-interactive group rounded-xl border border-border bg-surface-elevated p-5 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-serif text-xl text-charcoal">{city.name}</p>
                  <span className="ps-arrow-glide text-sm text-bronze" aria-hidden="true">
                    →
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{city.blurb}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 max-w-xl">
          <h2 className="font-serif text-3xl text-charcoal">{home("pillarsHeading")}</h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <Card>
            <CardHeader>
              <span className="type-editorial-italic type-numeric text-3xl text-bronze">01</span>
              <CardTitle className="pt-2">{home("pillar1Title")}</CardTitle>
              <CardDescription>{home("pillar1Body")}</CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <span className="type-editorial-italic type-numeric text-3xl text-bronze">02</span>
              <CardTitle className="pt-2">{home("pillar2Title")}</CardTitle>
              <CardDescription>{home("pillar2Body")}</CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <span className="type-editorial-italic type-numeric text-3xl text-bronze">03</span>
              <CardTitle className="pt-2">{home("pillar3Title")}</CardTitle>
              <CardDescription>{home("pillar3Body")}</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>
    </div>
  );
}
