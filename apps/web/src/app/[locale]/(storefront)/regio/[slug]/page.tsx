import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@privesauna/ui";
import { parseEnv, serializeJsonLd } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { LocationEditorialRow } from "@/components/storefront/location-editorial-row";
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
    <div className="bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />

      {/* Editorial regional header */}
      <section className="border-b border-border bg-gradient-to-b from-surface/75 to-canvas">
        <div className="mx-auto max-w-6xl px-4 pb-10 pt-10 sm:px-6">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-ink-muted">
            <Link href="/" className="hover:text-charcoal">
              EigenSauna
            </Link>
            <span aria-hidden="true">/</span>
            <Link href="/zoeken" className="hover:text-charcoal">
              Zoeken
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-charcoal">{region.name}</span>
          </nav>

          <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <header className="max-w-3xl space-y-2.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                {region.province} · Binnen {region.radiusKm} km
              </p>
              <h1 className="font-serif text-3xl font-normal tracking-tight text-charcoal sm:text-4xl">
                {region.headline}
              </h1>
              <p className="text-sm leading-relaxed text-ink-muted sm:text-base">{region.intro}</p>
            </header>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button asChild variant="charcoal" size="sm">
                <Link href={`/zoeken?q=${encodeURIComponent(region.name)}&available_today=true`}>
                  Vandaag vrij in {region.name}
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href={`/zoeken?q=${encodeURIComponent(region.name)}`}>
                  Filter op datum &amp; kaart
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {results.length === 0 ? (
          <div className="my-6 rounded-2xl border border-border bg-surface/50 px-6 py-12 text-center">
            <h2 className="font-serif text-2xl font-normal text-charcoal">
              Nog geen aangesloten locaties binnen {region.radiusKm} km van {region.name}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-ink-muted">
              Bekijk alle beschikbare privé sauna suites in heel Nederland of meld jouw locatie aan
              als partner.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button asChild variant="charcoal" size="sm">
                <Link href="/zoeken">Bekijk alle locaties</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/partner/onboarding">Meld je locatie aan</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {results.map((loc) => (
              <LocationEditorialRow key={loc.id} location={loc} />
            ))}
          </div>
        )}

        <section className="mt-12 border-t border-border pt-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-serif text-xl font-normal text-charcoal">
              Andere wellness-regio&apos;s in Nederland
            </h2>
            <Link
              href="/zoeken"
              className="text-xs font-medium text-bronze-ink underline-offset-4 hover:underline"
            >
              Alle locaties op kaart bekijken →
            </Link>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {DUTCH_SEO_REGIONS.map((r) => {
              const isCurrent = r.slug === region.slug;
              return (
                <Link
                  key={r.slug}
                  href={`/regio/${r.slug}`}
                  className={`rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
                    isCurrent
                      ? "border-charcoal bg-charcoal text-surface-elevated"
                      : "border-border bg-surface-elevated text-charcoal-soft hover:border-charcoal hover:text-charcoal"
                  }`}
                >
                  Privé sauna {r.name}
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
