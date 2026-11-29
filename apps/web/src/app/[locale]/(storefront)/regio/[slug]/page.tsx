import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { formatEuroCents, parseEnv, serializeJsonLd } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { VenueVisual } from "@/components/storefront/venue-visual";
import { searchPublicLocations } from "@/lib/storefront";
import {
  buildBreadcrumbJsonLd,
  DUTCH_SEO_REGIONS,
  findSeoRegion,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const region = findSeoRegion(slug);
  if (!region) {
    return { title: "Regio niet gevonden — EigenSauna" };
  }
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return {
    title: `${region.headline} | EigenSauna`,
    description: region.metaDescription,
    alternates: {
      canonical: `${baseUrl}/${locale}/regio/${region.slug}`,
      languages: {
        nl: `${baseUrl}/nl/regio/${region.slug}`,
        en: `${baseUrl}/en/regio/${region.slug}`,
        de: `${baseUrl}/de/regio/${region.slug}`,
      },
    },
  };
}

export default async function RegionLandingPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const region = findSeoRegion(slug);
  if (!region) {
    notFound();
  }

  const { locations: results } = await searchPublicLocations({
    lat: region.lat,
    lng: region.lng,
    radiusKm: region.radiusKm,
  });

  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "EigenSauna", url: `${baseUrl}/${locale}` },
    { name: "Zoeken", url: `${baseUrl}/${locale}/zoeken` },
    { name: region.name, url: `${baseUrl}/${locale}/regio/${region.slug}` },
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />

      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-ink-muted">
        <Link href="/" className="hover:text-charcoal">
          EigenSauna
        </Link>
        <span>/</span>
        <Link href="/zoeken" className="hover:text-charcoal">
          Zoeken
        </Link>
        <span>/</span>
        <span className="text-charcoal">{region.name}</span>
      </nav>

      <header className="ps-reveal max-w-3xl space-y-3">
        <Badge tone="bronze" className="type-kicker">{region.province}</Badge>
        <h1 className="type-display text-4xl font-normal text-charcoal sm:text-5xl">{region.headline}</h1>
        <p className="type-lead text-base text-ink-muted">{region.intro}</p>
      </header>

      {results.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Nog geen aangesloten locaties binnen {region.radiusKm} km van {region.name}</CardTitle>
            <CardDescription>
              Bekijk alle beschikbare privé sauna suites in heel Nederland of meld jouw locatie aan als partner.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/zoeken">Bekijk alle locaties</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/partner/onboarding">Meld je locatie aan</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {results.map((loc) => (
            <Card key={loc.id} className="ps-card-interactive group overflow-hidden">
              <Link href={`/sauna/${loc.slug}`} className="block overflow-hidden">
                <VenueVisual
                  slug={loc.slug}
                  label={loc.name}
                  imageUrl={loc.coverImageUrl}
                  className="ps-media-drift h-44 w-full"
                />
              </Link>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="sand">{loc.city}</Badge>
                  {loc.distanceKm !== null && (
                    <span className="ps-tabular text-xs text-ink-muted">{loc.distanceKm.toFixed(1)} km</span>
                  )}
                </div>
                <CardTitle className="pt-1">
                  <Link href={`/sauna/${loc.slug}`} className="transition-colors hover:text-bronze">
                    {loc.name}
                  </Link>
                </CardTitle>
                <CardDescription className="ps-tabular">
                  {loc.suiteCount} privé suite(s) · Vanaf{" "}
                  {loc.minPriceCents !== null ? formatEuroCents(loc.minPriceCents) : "Op aanvraag"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full">
                  <Link href={`/sauna/${loc.slug}`}>Bekijk live beschikbaarheid</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <section className="border-t border-border pt-8">
        <h2 className="font-serif text-xl text-charcoal">Populaire wellness-regio&apos;s</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {DUTCH_SEO_REGIONS.map((r) => (
            <Link
              key={r.slug}
              href={`/regio/${r.slug}`}
              className="rounded-full border border-border bg-surface-elevated px-4 py-1.5 text-xs font-medium text-charcoal transition-colors hover:border-border-bronze hover:bg-bronze-soft/50"
            >
              Privé sauna {r.name}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
