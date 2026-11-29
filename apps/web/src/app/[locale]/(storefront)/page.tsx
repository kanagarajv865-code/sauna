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
import { HeroSearchForm } from "@/components/storefront/hero-search-form";
import { VenueVisual } from "@/components/storefront/venue-visual";
import {
  FACILITY_OPTIONS,
  getFacilityLabel,
  searchPublicLocations,
} from "@/lib/storefront";

export const dynamic = "force-dynamic";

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
      <section className="border-b border-border bg-gradient-to-b from-surface/85 via-canvas to-canvas">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
          <div className="max-w-3xl space-y-6">
            <Badge tone="bronze" className="type-kicker">
              {home("eyebrow")}
            </Badge>
            <h1 className="type-display text-[2.5rem] font-normal text-charcoal sm:text-5xl md:text-[3.85rem]">
              {heroLeadPhrase}
              {heroAccentPhrase ? (
                <>
                  {" "}
                  <span className="type-editorial-italic text-bronze-ink">
                    — {heroAccentPhrase}
                  </span>
                </>
              ) : null}
            </h1>
            <p className="type-lead max-w-2xl text-base text-ink-muted md:text-lg">
              {home("heroSubtitle")}
            </p>
          </div>

          <Card className="mt-10 border-border-strong/70 bg-surface-elevated">
            <CardContent className="p-5 sm:p-6">
              <HeroSearchForm
                placeLabel={home("searchPlaceLabel")}
                placePlaceholder={home("searchPlacePlaceholder")}
                dateLabel={home("searchDateLabel")}
                guestsLabel={home("searchGuestsLabel")}
                ctaLabel={brand("mainCta")}
                defaultDate={todayAmsterdam}
              />

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
                <Link
                  href="/zoeken?available_today=true"
                  className="rounded-full border border-bronze/40 bg-bronze-soft px-3.5 py-1.5 text-xs font-medium text-bronze-ink transition-colors hover:bg-bronze hover:text-surface-elevated"
                >
                  Vandaag beschikbaar
                </Link>
                {FACILITY_OPTIONS.slice(0, 6).map((facility) => (
                  <Link
                    key={facility.slug}
                    href={`/zoeken?facilities=${facility.slug}`}
                    className="rounded-full border border-border bg-surface/70 px-3.5 py-1.5 text-xs text-charcoal-soft transition-colors hover:border-bronze hover:text-charcoal"
                  >
                    {facility.label}
                  </Link>
                ))}
              </div>
              <p className="mt-3 text-xs text-ink-muted">{home("searchShellNote")}</p>
            </CardContent>
          </Card>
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
                className="group flex flex-col overflow-hidden transition-shadow hover:shadow-md"
              >
                <Link href={`/sauna/${loc.slug}`} className="block overflow-hidden">
                  <VenueVisual
                    slug={loc.slug}
                    label={loc.name}
                    imageUrl={loc.coverImageUrl}
                    className="h-48 w-full transition-transform duration-500 group-hover:scale-[1.02]"
                  />
                </Link>
                <CardHeader className="flex-1 space-y-2 pb-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>
                      {loc.city}
                      {loc.province ? `, ${loc.province}` : ""}
                    </span>
                    {loc.reviewCount > 0 ? (
                      <Badge tone="sage" className="type-numeric">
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
                        className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium text-charcoal-soft"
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
                    <p className="type-price text-2xl font-normal text-charcoal">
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

      <section className="border-y border-border bg-surface/50">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="font-serif text-2xl text-charcoal">{home("citiesHeading")}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_CITIES.map((city) => (
              <Link
                key={city.name}
                href={`/zoeken?city=${encodeURIComponent(city.name)}`}
                className="rounded-lg border border-border bg-surface-elevated p-5 transition-colors hover:border-bronze"
              >
                <p className="font-serif text-xl text-charcoal">{city.name}</p>
                <p className="mt-1 text-xs text-ink-muted">{city.blurb}</p>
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
