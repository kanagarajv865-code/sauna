"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button, Input, Label } from "@privesauna/ui";
import { useRouter } from "@/i18n/navigation";
import { LocationEditorialRow } from "./location-editorial-row";
import { NetherlandsMapPanel } from "./netherlands-map-panel";
import {
  ApiErrorState,
  SearchNoResultsState,
  SearchResultsSkeleton,
  type ActiveFilterChip,
} from "./states";
import {
  classifyApiError,
  isOfflineOrServerError,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import {
  FACILITY_OPTIONS,
  formatDurationLabel,
  formatShortDutchDate,
  getFacilityLabel,
  type PublicLocationCard,
} from "@/lib/storefront-shared";
import {
  DEFAULT_SEARCH_FILTER_LABELS,
  formatMobileFiltersToggleLabel,
  getMobileFilterToggleAriaProps,
  nextMobileFiltersOpenState,
  SEARCH_FILTERS_PANEL_ID,
  type SearchFilterToggleLabels,
} from "@/lib/search-filter-utils";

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

const BUDGET_PRESETS = [
  { value: "", label: "Alle budgetten" },
  { value: "110", label: "Tot € 110" },
  { value: "130", label: "Tot € 130" },
  { value: "160", label: "Tot € 160" },
  { value: "200", label: "Tot € 200" },
] as const;

const QUICK_CITIES = ["Utrecht", "Amsterdam", "Rotterdam", "Eindhoven"] as const;

export function SearchExplorer({
  initialLocations,
  initialEffectiveDate,
  initialFilters,
  todayAmsterdam,
  filterLabels = DEFAULT_SEARCH_FILTER_LABELS,
}: {
  initialLocations: PublicLocationCard[];
  initialEffectiveDate: string | null;
  initialFilters: SearchExplorerInitialState;
  todayAmsterdam: string;
  filterLabels?: SearchFilterToggleLabels;
}) {
  const router = useRouter();
  const tLoading = useTranslations("states.loading");
  const [filters, setFilters] = React.useState<SearchExplorerInitialState>(initialFilters);
  const [locations, setLocations] = React.useState<PublicLocationCard[]>(initialLocations);
  const [effectiveDate, setEffectiveDate] = React.useState<string | null>(initialEffectiveDate);
  const [viewMode, setViewMode] = React.useState<"list" | "map">("list");
  const [selectedMapSlug, setSelectedMapSlug] = React.useState<string | null>(
    initialLocations[0]?.slug ?? null,
  );
  const [hoveredSlug, setHoveredSlug] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  React.useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const runSearch = React.useCallback(
    async (next: SearchExplorerInitialState) => {
      setLoading(true);
      setError(null);
      setErrorKind(null);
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
        const json = (await res.json().catch(() => ({}))) as {
          locations?: PublicLocationCard[];
          effectiveDate?: string | null;
          error?: { message?: string };
        };
        if (!res.ok) {
          const kind = classifyApiError({
            status: res.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          });
          setErrorKind(kind);
          setError(json.error?.message ?? "Zoeken mislukt.");
          return;
        }
        const nextList = json.locations ?? [];
        setLocations(nextList);
        setEffectiveDate(json.effectiveDate ?? null);
        setSelectedMapSlug((prev) =>
          nextList.some((l) => l.slug === prev) ? prev : (nextList[0]?.slug ?? null),
        );
      } catch (err) {
        const kind = classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        setErrorKind(kind);
        setError(err instanceof Error ? err.message : "Zoeken mislukt.");
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  function applyFilterPatch(patch: Partial<SearchExplorerInitialState>) {
    const next: SearchExplorerInitialState = { ...filters, ...patch };
    setFilters(next);
    void runSearch(next);
  }

  function toggleFacility(slug: string) {
    const exists = filters.facilities.includes(slug);
    applyFilterPatch({
      facilities: exists
        ? filters.facilities.filter((f) => f !== slug)
        : [...filters.facilities, slug],
    });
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

  // Active filter chips for clear single-click dismissal
  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (filters.q.trim() || filters.city.trim()) {
    const label = filters.city.trim() || filters.q.trim();
    activeChips.push({
      key: "place",
      label,
      onClear: () => applyFilterPatch({ q: "", city: "" }),
    });
  }
  if (filters.availableToday) {
    activeChips.push({
      key: "today",
      label: "Vandaag beschikbaar",
      onClear: () => applyFilterPatch({ availableToday: false, date: "" }),
    });
  } else if (filters.date) {
    activeChips.push({
      key: "date",
      label: formatShortDutchDate(filters.date),
      onClear: () => applyFilterPatch({ date: "" }),
    });
  }
  if (filters.guests) {
    activeChips.push({
      key: "guests",
      label: `${filters.guests} ${filters.guests === "1" ? "gast" : "gasten"}`,
      onClear: () => applyFilterPatch({ guests: "" }),
    });
  }
  if (filters.durationMins) {
    activeChips.push({
      key: "duration",
      label: formatDurationLabel(Number(filters.durationMins)),
      onClear: () => applyFilterPatch({ durationMins: "" }),
    });
  }
  if (filters.maxPriceEur) {
    activeChips.push({
      key: "budget",
      label: `Tot € ${filters.maxPriceEur}`,
      onClear: () => applyFilterPatch({ maxPriceEur: "" }),
    });
  }
  for (const fac of filters.facilities) {
    activeChips.push({
      key: `fac-${fac}`,
      label: getFacilityLabel(fac),
      onClear: () => toggleFacility(fac),
    });
  }

  const activeFilterChips: ActiveFilterChip[] = activeChips.map((chip) => ({
    id: chip.key,
    label: chip.label,
    onRemove: chip.onClear,
  }));

  function handleSelectAvailableToday() {
    const next: SearchExplorerInitialState = {
      q: "",
      city: "",
      date: todayAmsterdam,
      durationMins: "",
      guests: "",
      maxPriceEur: "",
      facilities: [],
      availableToday: true,
      sort: filters.sort,
    };
    setFilters(next);
    void runSearch(next);
  }

  const placeHeading = filters.city.trim() || filters.q.trim();
  const activeFilterCount = activeChips.length;
  const showApiErrorInstead =
    Boolean(error) && isOfflineOrServerError(errorKind) && locations.length === 0;
  const mobileFilterToggleAria = getMobileFilterToggleAriaProps(
    drawerOpen,
    SEARCH_FILTERS_PANEL_ID,
  );

  function buildLocationHref(slug: string, time?: string): string {
    const params = new URLSearchParams();
    if (effectiveDate) params.set("date", effectiveDate);
    if (filters.guests) params.set("guests", filters.guests);
    if (filters.durationMins) params.set("duration_mins", filters.durationMins);
    if (time) params.set("time", time);
    const qs = params.toString();
    return qs ? `/sauna/${slug}?${qs}` : `/sauna/${slug}`;
  }

  return (
    <div className="bg-canvas">
      {/* Calm editorial header */}
      <section className="border-b border-border bg-gradient-to-b from-surface/75 to-canvas">
        <div className="mx-auto max-w-6xl px-4 pb-8 pt-10 sm:px-6 md:pt-12">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                Live suite-beschikbaarheid
              </p>
              <h1 className="font-serif text-3xl font-normal tracking-tight text-charcoal sm:text-4xl">
                {placeHeading
                  ? `Privé sauna's in ${placeHeading}`
                  : "Privé sauna's in Nederland"}
              </h1>
              <p className="max-w-2xl text-sm text-ink-muted">
                Altijd transparante all-in prijzen inclusief 21% BTW en gegarandeerde schoonmaaktijd
                tussen elke reservering.
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs text-ink-muted" aria-live="polite">
              <span className="font-medium text-charcoal">
                {loading
                  ? "Beschikbaarheid bijwerken..."
                  : `${locations.length} ${locations.length === 1 ? "locatie" : "locaties"}`}
              </span>
              {effectiveDate && !loading ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-sage">
                    Vrije tijden op {formatShortDutchDate(effectiveDate)}
                  </span>
                </>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="lg:hidden"
                {...mobileFilterToggleAria}
                onClick={() =>
                  setDrawerOpen((open) => nextMobileFiltersOpenState(open, "toggle"))
                }
              >
                {formatMobileFiltersToggleLabel({
                  isOpen: drawerOpen,
                  activeCount: activeFilterCount,
                  labels: filterLabels,
                })}
              </Button>
            </div>
          </div>

          {/* Unified concierge search strip — clean single bar, no card soup */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(filters);
            }}
            className="mt-7 rounded-2xl border border-border-strong/70 bg-surface-elevated p-2 shadow-soft"
          >
            <div className="grid gap-2 md:grid-cols-[1.5fr_1.15fr_0.75fr_0.75fr_0.85fr_auto] md:items-center md:gap-0 md:divide-x md:divide-border">
              {/* Place / postcode */}
              <div className="px-3 py-1.5">
                <label
                  htmlFor="search-place"
                  className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
                >
                  Waar
                </label>
                <input
                  id="search-place"
                  type="text"
                  value={filters.q}
                  onChange={(e) => setFilters({ ...filters, q: e.target.value, city: "" })}
                  placeholder="Stad, regio of postcode"
                  className="mt-0.5 w-full bg-transparent text-sm text-charcoal placeholder:text-ink-muted/70 focus:outline-none"
                />
              </div>

              {/* Date + Vandaag quick toggle */}
              <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="search-date"
                    className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
                  >
                    Datum
                  </label>
                  <input
                    id="search-date"
                    type="date"
                    min={todayAmsterdam}
                    value={filters.availableToday ? todayAmsterdam : filters.date}
                    onChange={(e) =>
                      applyFilterPatch({
                        date: e.target.value,
                        availableToday: false,
                      })
                    }
                    className="mt-0.5 w-full bg-transparent text-sm text-charcoal focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  aria-pressed={filters.availableToday}
                  onClick={() =>
                    applyFilterPatch({
                      availableToday: !filters.availableToday,
                      date: !filters.availableToday ? todayAmsterdam : "",
                    })
                  }
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    filters.availableToday
                      ? "border-charcoal bg-charcoal text-surface-elevated"
                      : "border-bronze/40 bg-bronze-soft/70 text-bronze-ink hover:border-bronze"
                  }`}
                >
                  Vandaag
                </button>
              </div>

              {/* Guests */}
              <div className="px-3 py-1.5">
                <label
                  htmlFor="search-guests"
                  className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
                >
                  Gasten
                </label>
                <select
                  id="search-guests"
                  value={filters.guests}
                  onChange={(e) => applyFilterPatch({ guests: e.target.value })}
                  className="mt-0.5 w-full bg-transparent text-sm text-charcoal focus:outline-none"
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

              {/* Duration */}
              <div className="px-3 py-1.5">
                <label
                  htmlFor="search-duration"
                  className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
                >
                  Duur
                </label>
                <select
                  id="search-duration"
                  value={filters.durationMins}
                  onChange={(e) => applyFilterPatch({ durationMins: e.target.value })}
                  className="mt-0.5 w-full bg-transparent text-sm text-charcoal focus:outline-none"
                >
                  <option value="">Alle</option>
                  <option value="120">2 uur</option>
                  <option value="180">3 uur</option>
                  <option value="240">4 uur</option>
                </select>
              </div>

              {/* Budget */}
              <div className="px-3 py-1.5">
                <label
                  htmlFor="search-budget"
                  className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
                >
                  Budget
                </label>
                <select
                  id="search-budget"
                  value={filters.maxPriceEur}
                  onChange={(e) => applyFilterPatch({ maxPriceEur: e.target.value })}
                  className="mt-0.5 w-full bg-transparent text-sm text-charcoal focus:outline-none"
                >
                  {BUDGET_PRESETS.map((preset) => (
                    <option key={preset.label} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                  {filters.maxPriceEur &&
                  !BUDGET_PRESETS.some((p) => p.value === filters.maxPriceEur) ? (
                    <option value={filters.maxPriceEur}>Tot € {filters.maxPriceEur}</option>
                  ) : null}
                </select>
              </div>

              {/* Submit */}
              <div className="pt-1 md:pl-2 md:pt-0">
                <Button
                  type="submit"
                  variant="charcoal"
                  size="md"
                  className="w-full rounded-xl md:w-auto"
                  disabled={loading}
                >
                  {loading ? "Zoeken..." : "Zoeken"}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Sticky quiet refinement bar: facilities + sort + view toggle */}
      <div className="sticky top-16 z-20 border-b border-border bg-canvas/95 backdrop-blur-md sm:top-20">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          {/* Scrollable facility chips */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0"
            role="group"
            aria-label={filterLabels.facilitiesFilterAria}
          >
            {FACILITY_OPTIONS.map((fac) => {
              const active = filters.facilities.includes(fac.slug);
              return (
                <button
                  key={fac.slug}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleFacility(fac.slug)}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-charcoal bg-charcoal text-surface-elevated"
                      : "border-border bg-surface-elevated/80 text-charcoal-soft hover:border-charcoal/50 hover:text-charcoal"
                  }`}
                >
                  {fac.label}
                </button>
              );
            })}
          </div>

          {/* Right toolbar controls: All filters drawer, Sort, List/Map switch */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 lg:justify-end">
            <button
              type="button"
              {...mobileFilterToggleAria}
              onClick={() =>
                setDrawerOpen((open) => nextMobileFiltersOpenState(open, "toggle"))
              }
              className="inline-flex h-9 items-center gap-2 rounded-full border border-border-strong bg-surface-elevated px-3.5 text-xs font-medium text-charcoal transition-colors hover:border-charcoal"
            >
              <span>{filterLabels.filters}</span>
              {activeFilterCount > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-bronze px-1 text-[10px] font-semibold text-surface-elevated">
                  {activeFilterCount}
                </span>
              ) : null}
            </button>

            <select
              aria-label={filterLabels.sortResultsAria}
              value={filters.sort}
              onChange={(e) =>
                applyFilterPatch({
                  sort: e.target.value as SearchExplorerInitialState["sort"],
                })
              }
              className="h-9 rounded-full border border-border-strong bg-surface-elevated px-3.5 text-xs font-medium text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
            >
              <option value="recommended">Aanbevolen</option>
              <option value="price_asc">Prijs: laag → hoog</option>
              <option value="price_desc">Prijs: hoog → laag</option>
              <option value="rating">Best beoordeeld</option>
            </select>

            <div
              className="inline-flex rounded-full border border-border-strong bg-surface-elevated p-0.5"
              role="group"
              aria-label={filterLabels.viewModeAria}
            >
              <button
                type="button"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                  viewMode === "list"
                    ? "bg-charcoal text-surface-elevated"
                    : "text-charcoal-soft hover:text-charcoal"
                }`}
              >
                Lijst
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "map"}
                onClick={() => setViewMode("map")}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                  viewMode === "map"
                    ? "bg-charcoal text-surface-elevated"
                    : "text-charcoal-soft hover:text-charcoal"
                }`}
              >
                Kaart
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main results stage */}
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
        {/* Active filter summary strip */}
        {activeChips.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-border/70 pb-4">
            <span className="text-xs text-ink-muted">Actief:</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-xs font-medium text-charcoal transition-colors hover:bg-surface-muted"
              >
                <span>{chip.label}</span>
                <span aria-hidden="true" className="text-ink-muted">
                  ×
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={handleReset}
              className="ml-1 text-xs font-medium text-bronze-ink underline-offset-4 hover:underline"
            >
              {filterLabels.clearAll}
            </button>
          </div>
        ) : null}

        {error ? (
          <div className="mb-6">
            {isOfflineOrServerError(errorKind) ? (
              <ApiErrorState
                kind={errorKind ?? "server"}
                variant="panel"
                retrying={loading}
                onRetry={() => void runSearch(filters)}
              />
            ) : (
              <div
                role="alert"
                className="rounded-xl border border-terracotta/35 border-l-[3px] border-l-terracotta bg-surface-elevated px-4 py-3 text-sm text-terracotta"
              >
                {error}
              </div>
            )}
          </div>
        ) : null}

        {loading && locations.length === 0 ? (
          <SearchResultsSkeleton label={tLoading("search")} />
        ) : showApiErrorInstead ? null : locations.length === 0 ? (
          <SearchNoResultsState
            activeFilters={activeFilterChips}
            onResetAll={handleReset}
            onSelectAvailableToday={handleSelectAvailableToday}
          />
        ) : viewMode === "map" ? (
          <div
            className={`grid gap-8 lg:grid-cols-[minmax(0,1fr)_430px] xl:grid-cols-[minmax(0,1fr)_470px] ${
              loading ? "opacity-60 transition-opacity" : ""
            }`}
          >
            <div className="divide-y divide-border">
              {locations.map((loc) => (
                <LocationEditorialRow
                  key={loc.id}
                  location={loc}
                  effectiveDate={effectiveDate}
                  buildDetailHref={buildLocationHref}
                  compact
                  highlighted={hoveredSlug === loc.slug || selectedMapSlug === loc.slug}
                  onHighlight={setHoveredSlug}
                  onSelectMap={(slug) => setSelectedMapSlug(slug)}
                />
              ))}
            </div>

            <div className="order-first lg:order-last">
              <div className="lg:sticky lg:top-36">
                <NetherlandsMapPanel
                  locations={locations}
                  effectiveDate={effectiveDate}
                  buildDetailHref={(slug) => buildLocationHref(slug)}
                  selectedSlug={selectedMapSlug}
                  hoveredSlug={hoveredSlug}
                  onSelect={setSelectedMapSlug}
                  onHover={setHoveredSlug}
                />
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`divide-y divide-border ${
              loading ? "opacity-60 transition-opacity" : ""
            }`}
          >
            {locations.map((loc) => (
              <LocationEditorialRow
                key={loc.id}
                location={loc}
                effectiveDate={effectiveDate}
                buildDetailHref={buildLocationHref}
              />
            ))}
          </div>
        )}
      </div>

      {/* Slide-over filter drawer (calm, zero nested card clutter) */}
      {drawerOpen ? (
        <div
          id={SEARCH_FILTERS_PANEL_ID}
          className="fixed inset-0 z-50 flex justify-end bg-charcoal/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={filterLabels.filtersPanelAria}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDrawerOpen((open) => nextMobileFiltersOpenState(open, "close"));
            }
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col bg-canvas shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-6 py-5">
              <div>
                <h2 className="font-serif text-2xl font-normal text-charcoal">
                  {filterLabels.filters}
                </h2>
                <p className="text-xs text-ink-muted">
                  {locations.length} {locations.length === 1 ? "locatie" : "locaties"} beschikbaar
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDrawerOpen((open) => nextMobileFiltersOpenState(open, "close"))
                }
                aria-label={filterLabels.closeFilters}
                className="rounded-full border border-border px-3 py-1 text-xs font-medium text-charcoal hover:border-charcoal"
              >
                {filterLabels.closeFilters}
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
              <div className="space-y-2">
                <Label htmlFor="drawer-q">Plaats, regio of postcode</Label>
                <Input
                  id="drawer-q"
                  value={filters.q}
                  onChange={(e) => setFilters({ ...filters, q: e.target.value, city: "" })}
                  placeholder="Bijv. Utrecht, 1017, Eindhoven"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_CITIES.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => setFilters({ ...filters, q: city, city })}
                      className="rounded-full border border-border bg-surface/60 px-2.5 py-1 text-[11px] text-charcoal-soft hover:border-charcoal hover:text-charcoal"
                    >
                      {city}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-5">
                <Label htmlFor="drawer-date">Datum &amp; live beschikbaarheid</Label>
                <Input
                  id="drawer-date"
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
                <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-sm text-charcoal">
                  <input
                    type="checkbox"
                    checked={filters.availableToday}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        availableToday: e.target.checked,
                        date: e.target.checked ? todayAmsterdam : "",
                      })
                    }
                    className="h-4 w-4 accent-[var(--ps-bronze)]"
                  />
                  <span>Alleen vandaag beschikbare suites tonen</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-border pt-5">
                <div className="space-y-1.5">
                  <Label htmlFor="drawer-guests">Aantal gasten</Label>
                  <select
                    id="drawer-guests"
                    value={filters.guests}
                    onChange={(e) => setFilters({ ...filters, guests: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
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
                  <Label htmlFor="drawer-duration">Verblijfsduur</Label>
                  <select
                    id="drawer-duration"
                    value={filters.durationMins}
                    onChange={(e) => setFilters({ ...filters, durationMins: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
                  >
                    <option value="">Alle</option>
                    <option value="120">2 uur</option>
                    <option value="180">3 uur</option>
                    <option value="240">4 uur</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-5">
                <Label htmlFor="drawer-max-price">Maximum all-in prijs (€)</Label>
                <Input
                  id="drawer-max-price"
                  type="number"
                  min={50}
                  step={10}
                  value={filters.maxPriceEur}
                  onChange={(e) => setFilters({ ...filters, maxPriceEur: e.target.value })}
                  placeholder="Bijv. 150"
                />
              </div>

              <div className="space-y-3 border-t border-border pt-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  Faciliteiten
                </p>
                <div className="flex flex-wrap gap-2">
                  {FACILITY_OPTIONS.map((fac) => {
                    const active = filters.facilities.includes(fac.slug);
                    return (
                      <button
                        key={fac.slug}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setFilters({
                            ...filters,
                            facilities: active
                              ? filters.facilities.filter((f) => f !== fac.slug)
                              : [...filters.facilities, fac.slug],
                          })
                        }
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? "border-charcoal bg-charcoal text-surface-elevated"
                            : "border-border bg-surface-elevated text-charcoal-soft hover:border-charcoal"
                        }`}
                      >
                        {fac.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border bg-surface/50 px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  handleReset();
                  setDrawerOpen((open) => nextMobileFiltersOpenState(open, "reset"));
                }}
                className="text-xs font-medium text-ink-muted underline-offset-4 hover:text-charcoal hover:underline"
              >
                {filterLabels.clearAll}
              </button>
              <Button
                type="button"
                variant="charcoal"
                onClick={() => {
                  void runSearch(filters);
                  setDrawerOpen((open) => nextMobileFiltersOpenState(open, "apply"));
                }}
                disabled={loading}
              >
                {loading ? "Zoeken..." : filterLabels.applyFilters}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
