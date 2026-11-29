"use client";

import * as React from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import { Link, useRouter } from "@/i18n/navigation";
import { VenueVisual } from "./venue-visual";
import {
  FACILITY_OPTIONS,
  getFacilityLabel,
  type PublicLocationCard,
} from "@/lib/storefront-shared";

export interface SearchExplorerInitialState {
  q: string;
  city: string;
  date: string;
  durationMins: string;
  guests: string;
  maxPriceEur: string;
  facilities: string[];
  availableToday: boolean;
  sort: "recommended" | "price_asc" | "price_desc" | "rating";
}

// Bounding box covering the Netherlands for clean pin projection on the map panel.
const NL_BOUNDS = {
  minLat: 50.7,
  maxLat: 53.6,
  minLng: 3.3,
  maxLng: 7.25,
};

function projectToMap(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng - NL_BOUNDS.minLng) / (NL_BOUNDS.maxLng - NL_BOUNDS.minLng)) * 360 + 20;
  const y = ((NL_BOUNDS.maxLat - lat) / (NL_BOUNDS.maxLat - NL_BOUNDS.minLat)) * 420 + 20;
  return {
    x: Math.min(380, Math.max(20, x)),
    y: Math.min(440, Math.max(20, y)),
  };
}

export function SearchExplorer({
  initialLocations,
  initialEffectiveDate,
  initialFilters,
  todayAmsterdam,
}: {
  initialLocations: PublicLocationCard[];
  initialEffectiveDate: string | null;
  initialFilters: SearchExplorerInitialState;
  todayAmsterdam: string;
}) {
  const router = useRouter();
  const [filters, setFilters] = React.useState<SearchExplorerInitialState>(initialFilters);
  const [locations, setLocations] = React.useState<PublicLocationCard[]>(initialLocations);
  const [effectiveDate, setEffectiveDate] = React.useState<string | null>(initialEffectiveDate);
  const [viewMode, setViewMode] = React.useState<"list" | "map">("list");
  const [selectedMapSlug, setSelectedMapSlug] = React.useState<string | null>(
    initialLocations[0]?.slug ?? null,
  );
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [filtersOpenMobile, setFiltersOpenMobile] = React.useState(false);

  const runSearch = React.useCallback(
    async (next: SearchExplorerInitialState) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (next.q.trim()) params.set("q", next.q.trim());
      if (next.city.trim()) params.set("city", next.city.trim());
      if (next.availableToday) {
        params.set("available_today", "true");
      } else if (next.date) {
        params.set("date", next.date);
      }
      if (next.durationMins) params.set("duration_mins", next.durationMins);
      if (next.guests) params.set("guests", next.guests);
      if (next.maxPriceEur) {
        const cents = Math.round(Number(next.maxPriceEur) * 100);
        if (Number.isFinite(cents) && cents > 0) {
          params.set("max_price_cents", String(cents));
        }
      }
      if (next.facilities.length > 0) {
        params.set("facilities", next.facilities.join(","));
      }
      if (next.sort && next.sort !== "recommended") {
        params.set("sort", next.sort);
      }

      const qs = params.toString();
      router.replace(qs ? `/zoeken?${qs}` : "/zoeken", { scroll: false });

      try {
        const res = await fetch(`/api/v1/locations${qs ? `?${qs}` : ""}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as {
          locations?: PublicLocationCard[];
          effectiveDate?: string | null;
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(json.error?.message ?? "Zoeken mislukt.");
        }
        const nextList = json.locations ?? [];
        setLocations(nextList);
        setEffectiveDate(json.effectiveDate ?? null);
        setSelectedMapSlug((prev) =>
          nextList.some((l) => l.slug === prev) ? prev : (nextList[0]?.slug ?? null),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Zoeken mislukt.");
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  function toggleFacility(slug: string) {
    const exists = filters.facilities.includes(slug);
    const next: SearchExplorerInitialState = {
      ...filters,
      facilities: exists
        ? filters.facilities.filter((f) => f !== slug)
        : [...filters.facilities, slug],
    };
    setFilters(next);
    void runSearch(next);
  }

  function handleReset() {
    const clean: SearchExplorerInitialState = {
      q: "",
      city: "",
      date: "",
      durationMins: "",
      guests: "",
      maxPriceEur: "",
      facilities: [],
      availableToday: false,
      sort: "recommended",
    };
    setFilters(clean);
    void runSearch(clean);
  }

  const selectedMapLocation =
    locations.find((loc) => loc.slug === selectedMapSlug) ?? locations[0] ?? null;

  function buildLocationHref(slug: string): string {
    const params = new URLSearchParams();
    if (effectiveDate) params.set("date", effectiveDate);
    if (filters.guests) params.set("guests", filters.guests);
    if (filters.durationMins) params.set("duration_mins", filters.durationMins);
    const qs = params.toString();
    return qs ? `/sauna/${slug}?${qs}` : `/sauna/${slug}`;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <Badge tone="bronze">Live beschikbaarheid</Badge>
          <h1 className="mt-2 font-serif text-3xl text-charcoal md:text-4xl">
            Privé sauna&apos;s zoeken
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {loading
              ? "Beschikbaarheid wordt opgehaald..."
              : `${locations.length} ${locations.length === 1 ? "locatie" : "locaties"} gevonden${
                  effectiveDate ? ` met vrije tijdslots op ${effectiveDate}` : ""
                }.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={() => setFiltersOpenMobile((open) => !open)}
          >
            {filtersOpenMobile ? "Verberg filters" : "Filters"}
          </Button>
          <div className="inline-flex rounded-md border border-border-strong bg-surface-elevated p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "list"
                  ? "bg-charcoal text-surface-elevated"
                  : "text-charcoal-soft hover:text-charcoal"
              }`}
            >
              Lijst
            </button>
            <button
              type="button"
              onClick={() => setViewMode("map")}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "map"
                  ? "bg-charcoal text-surface-elevated"
                  : "text-charcoal-soft hover:text-charcoal"
              }`}
            >
              Kaart
            </button>
          </div>
          <select
            aria-label="Sorteer resultaten"
            value={filters.sort}
            onChange={(e) => {
              const next = {
                ...filters,
                sort: e.target.value as SearchExplorerInitialState["sort"],
              };
              setFilters(next);
              void runSearch(next);
            }}
            className="h-9 rounded-md border border-border-strong bg-surface-elevated px-3 text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
          >
            <option value="recommended">Aanbevolen</option>
            <option value="price_asc">Prijs: laag naar hoog</option>
            <option value="price_desc">Prijs: hoog naar laag</option>
            <option value="rating">Best beoordeeld</option>
          </select>
        </div>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside className={`${filtersOpenMobile ? "block" : "hidden"} lg:block`}>
          <Card>
            <CardHeader className="pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">Filters</CardTitle>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs text-bronze-ink underline-offset-2 hover:underline"
                >
                  Wis alles
                </button>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(filters);
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="filter-q">Plaats, postcode of naam</Label>
                  <Input
                    id="filter-q"
                    value={filters.q}
                    onChange={(e) => setFilters({ ...filters, q: e.target.value, city: "" })}
                    placeholder="Bijv. Utrecht, 1017"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="filter-date">Datum</Label>
                  <Input
                    id="filter-date"
                    type="date"
                    min={todayAmsterdam}
                    value={filters.availableToday ? todayAmsterdam : filters.date}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        date: e.target.value,
                        availableToday: false,
                      })
                    }
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-charcoal">
                  <input
                    type="checkbox"
                    checked={filters.availableToday}
                    onChange={(e) => {
                      const next = {
                        ...filters,
                        availableToday: e.target.checked,
                        date: e.target.checked ? todayAmsterdam : filters.date,
                      };
                      setFilters(next);
                      void runSearch(next);
                    }}
                    className="h-4 w-4 accent-[var(--ps-bronze)]"
                  />
                  <span>Vandaag beschikbaar</span>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="filter-guests">Gasten</Label>
                    <select
                      id="filter-guests"
                      value={filters.guests}
                      onChange={(e) => setFilters({ ...filters, guests: e.target.value })}
                      className="flex h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-2.5 text-sm text-charcoal"
                    >
                      <option value="">Alle</option>
                      <option value="1">1 gast</option>
                      <option value="2">2 gasten</option>
                      <option value="3">3 gasten</option>
                      <option value="4">4 gasten</option>
                      <option value="5">5 gasten</option>
                      <option value="6">6 gasten</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="filter-duration">Duur</Label>
                    <select
                      id="filter-duration"
                      value={filters.durationMins}
                      onChange={(e) => setFilters({ ...filters, durationMins: e.target.value })}
                      className="flex h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-2.5 text-sm text-charcoal"
                    >
                      <option value="">Alle</option>
                      <option value="120">2 uur</option>
                      <option value="180">3 uur</option>
                      <option value="240">4 uur</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="filter-max-price">Max. vanafprijs (€)</Label>
                  <Input
                    id="filter-max-price"
                    type="number"
                    min={50}
                    step={10}
                    value={filters.maxPriceEur}
                    onChange={(e) => setFilters({ ...filters, maxPriceEur: e.target.value })}
                    placeholder="Bijv. 150"
                  />
                </div>

                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Zoeken..." : "Filters toepassen"}
                </Button>
              </form>

              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                  Faciliteiten
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {FACILITY_OPTIONS.map((fac) => {
                    const active = filters.facilities.includes(fac.slug);
                    return (
                      <button
                        key={fac.slug}
                        type="button"
                        onClick={() => toggleFacility(fac.slug)}
                        className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                          active
                            ? "border-bronze bg-bronze text-surface-elevated"
                            : "border-border bg-surface/60 text-charcoal-soft hover:border-bronze"
                        }`}
                      >
                        {fac.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>
        </aside>

        <div>
          {error ? (
            <div className="mb-4 rounded-md border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
              {error}
            </div>
          ) : null}

          {locations.length === 0 ? (
            <Card>
              <CardContent className="space-y-3 p-10 text-center">
                <p className="font-serif text-2xl text-charcoal">
                  Geen privé sauna&apos;s voor deze selectie
                </p>
                <p className="text-sm text-ink-muted">
                  Pas je datum, plaats of faciliteiten aan om beschikbare suites te bekijken.
                </p>
                <Button type="button" variant="outline" onClick={handleReset}>
                  Toon alle locaties
                </Button>
              </CardContent>
            </Card>
          ) : viewMode === "map" ? (
            <div className="grid gap-6 md:grid-cols-[1.15fr_0.85fr]">
              <Card className="overflow-hidden">
                <CardContent className="p-4">
                  <div className="relative rounded-lg border border-border bg-surface/60 p-3">
                    <svg
                      viewBox="0 0 400 460"
                      className="h-[420px] w-full"
                      role="img"
                      aria-label="Kaart van Nederland met beschikbare privé sauna locaties"
                    >
                      <path
                        d="M155,48 L225,38 L315,62 L342,145 L330,220 L292,292 L262,385 L228,415 L205,355 L140,340 L76,305 L82,235 L118,160 L132,96 Z"
                        fill="var(--ps-canvas)"
                        stroke="var(--ps-border-strong)"
                        strokeWidth="2"
                      />
                      {locations.map((loc) => {
                        if (loc.latitude === null || loc.longitude === null) return null;
                        const { x, y } = projectToMap(loc.latitude, loc.longitude);
                        const active = loc.slug === selectedMapLocation?.slug;
                        return (
                          <g
                            key={loc.id}
                            transform={`translate(${x}, ${y})`}
                            onClick={() => setSelectedMapSlug(loc.slug)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={-34}
                              y={-15}
                              width={68}
                              height={28}
                              rx={14}
                              fill={active ? "var(--ps-charcoal)" : "var(--ps-bronze)"}
                              stroke="var(--ps-canvas)"
                              strokeWidth="2"
                            />
                            <text
                              x={0}
                              y={4}
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="600"
                              fontFamily="var(--ps-font-sans)"
                              fill="var(--ps-canvas)"
                            >
                              {formatEuroCents(loc.minPriceCents)}
                            </text>
                            <text
                              x={0}
                              y={26}
                              textAnchor="middle"
                              fontSize="10"
                              fontFamily="var(--ps-font-sans)"
                              fill="var(--ps-charcoal-soft)"
                            >
                              {loc.city}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </CardContent>
              </Card>

              <div>
                {selectedMapLocation ? (
                  <Card className="overflow-hidden">
                    <VenueVisual
                      slug={selectedMapLocation.slug}
                      label={selectedMapLocation.name}
                      imageUrl={selectedMapLocation.coverImageUrl}
                      className="h-44 w-full"
                    />
                    <CardHeader>
                      <div className="flex items-center justify-between text-xs text-ink-muted">
                        <span>{selectedMapLocation.city}</span>
                        <span>Tot {selectedMapLocation.maxGuests} gasten</span>
                      </div>
                      <CardTitle>{selectedMapLocation.name}</CardTitle>
                      {selectedMapLocation.summary ? (
                        <CardDescription>{selectedMapLocation.summary}</CardDescription>
                      ) : null}
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="flex flex-wrap gap-1.5">
                        {selectedMapLocation.facilities.map((fac) => (
                          <span
                            key={fac}
                            className="rounded-full bg-surface px-2.5 py-0.5 text-xs text-charcoal-soft"
                          >
                            {getFacilityLabel(fac)}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center justify-between border-t border-border pt-4">
                        <div>
                          <p className="text-[11px] text-ink-muted">Vanaf (incl. BTW)</p>
                          <p className="font-serif text-2xl text-charcoal">
                            {formatEuroCents(selectedMapLocation.minPriceCents)}
                          </p>
                        </div>
                        <Button asChild variant="charcoal">
                          <Link href={buildLocationHref(selectedMapLocation.slug)}>
                            Bekijk suites
                          </Link>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {locations.map((loc) => (
                <Card
                  key={loc.id}
                  className="ps-card-interactive group flex flex-col overflow-hidden"
                >
                  <Link
                    href={buildLocationHref(loc.slug)}
                    className="block overflow-hidden"
                  >
                    <VenueVisual
                      slug={loc.slug}
                      label={loc.name}
                      imageUrl={loc.coverImageUrl}
                      className="ps-media-drift h-44 w-full"
                    />
                  </Link>
                  <CardHeader className="flex-1 space-y-2 pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                      <span>
                        {loc.city} · {loc.suiteCount}{" "}
                        {loc.suiteCount === 1 ? "suite" : "suites"} · max {loc.maxGuests} gasten
                      </span>
                      {loc.reviewCount > 0 ? (
                        <Badge tone="sage" className="ps-tabular">
                          ★ {loc.ratingAvg.toFixed(1)} ({loc.reviewCount})
                        </Badge>
                      ) : (
                        <Badge tone="sand">Nieuw</Badge>
                      )}
                    </div>
                    <CardTitle className="text-xl">
                      <Link
                        href={buildLocationHref(loc.slug)}
                        className="transition-colors hover:text-bronze"
                      >
                        {loc.name}
                      </Link>
                    </CardTitle>
                    {loc.summary ? (
                      <CardDescription className="line-clamp-2">{loc.summary}</CardDescription>
                    ) : null}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {loc.availableSlotCount !== null ? (
                        <Badge tone="sage" className="ps-tabular">
                          <span className="ps-live-dot" aria-hidden="true" />
                          {loc.availableSlotCount} tijden vrij
                          {loc.earliestSlotTime ? ` vanaf ${loc.earliestSlotTime}` : ""}
                        </Badge>
                      ) : null}
                      {loc.depositBps > 0 ? (
                        <Badge tone="bronze" className="ps-tabular">
                          {(loc.depositBps / 100).toFixed(0)}% aanbetaling
                        </Badge>
                      ) : null}
                      {loc.facilities.slice(0, 4).map((fac) => (
                        <span
                          key={fac}
                          className="rounded-full border border-border/70 bg-surface/80 px-2.5 py-0.5 text-[11px] text-charcoal-soft"
                        >
                          {getFacilityLabel(fac)}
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
                      <Link href={buildLocationHref(loc.slug)}>
                        Bekijk suites &amp; tijden
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
