"use client";

import dynamic from "next/dynamic";
import * as React from "react";
import { useTranslations } from "next-intl";
import { Button, Input, Label } from "@privesauna/ui";
import { useRouter } from "@/i18n/navigation";
import { getNextRovingIndex, useFocusTrap } from "@/lib/a11y";
import { LocationEditorialRow } from "./location-editorial-row";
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
  buildSearchQueryParams,
  FACILITY_OPTIONS,
  formatDutchDuration,
  formatShortDutchDate,
  getFacilityLabel,
  isValidLocalDateString,
  type LocationSortOption,
  type PublicLocationCard,
  type SearchExplorerInitialState,
  type SearchViewMode,
} from "@/lib/storefront-shared";
import {
  DEFAULT_SEARCH_FILTER_LABELS,
  formatMobileFiltersToggleLabel,
  getMobileFilterToggleAriaProps,
  nextMobileFiltersOpenState,
  SEARCH_FILTERS_PANEL_ID,
  type SearchFilterToggleLabels,
} from "@/lib/search-filter-utils";

export type { SearchExplorerInitialState };

const BUDGET_PRESETS = [
  { value: "", label: "Alle budgetten" },
  { value: "110", label: "Tot € 110" },
  { value: "130", label: "Tot € 130" },
  { value: "160", label: "Tot € 160" },
  { value: "200", label: "Tot € 200" },
] as const;

const QUICK_CITIES = ["Utrecht", "Amsterdam", "Rotterdam", "Eindhoven"] as const;

function pickDefaultMapSlug(
  list: readonly PublicLocationCard[],
  previous: string | null,
): string | null {
  if (previous && list.some((l) => l.slug === previous)) {
    return previous;
  }
  const firstMapped = list.find(
    (l) =>
      l.latitude !== null &&
      l.longitude !== null &&
      Number.isFinite(l.latitude) &&
      Number.isFinite(l.longitude),
  );
  return firstMapped?.slug ?? list[0]?.slug ?? null;
}

function MapPanelSkeleton() {
  return (
    <div
      className="overflow-hidden rounded-2xl border border-border bg-surface/60"
      aria-busy="true"
      aria-label="Kaart wordt geladen"
    >
      <div className="h-10 border-b border-border/70 bg-canvas/80" />
      <div className="h-[460px] w-full animate-pulse bg-surface/70 sm:h-[540px]" />
    </div>
  );
}

const NetherlandsMapPanel = dynamic(
  () => import("./netherlands-map-panel").then((mod) => mod.NetherlandsMapPanel),
  {
    ssr: false,
    loading: () => <MapPanelSkeleton />,
  },
);
export function SearchExplorer({
  initialLocations,
  initialEffectiveDate,
  initialFilters,
  initialViewMode = "list",
  todayAmsterdam,
  filterLabels = DEFAULT_SEARCH_FILTER_LABELS,
}: {
  initialLocations: PublicLocationCard[];
  initialEffectiveDate: string | null;
  initialFilters: SearchExplorerInitialState;
  initialViewMode?: SearchViewMode;
  todayAmsterdam: string;
  filterLabels?: SearchFilterToggleLabels;
}) {
  const router = useRouter();
  const tLoading = useTranslations("states.loading");
  const [filters, setFilters] = React.useState<SearchExplorerInitialState>(initialFilters);
  const [locations, setLocations] = React.useState<PublicLocationCard[]>(initialLocations);
  const [effectiveDate, setEffectiveDate] = React.useState<string | null>(initialEffectiveDate);
  const [viewMode, setViewMode] = React.useState<SearchViewMode>(initialViewMode);
  const [selectedMapSlug, setSelectedMapSlug] = React.useState<string | null>(() =>
    pickDefaultMapSlug(initialLocations, null),
  );
  const [hoveredSlug, setHoveredSlug] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const drawerRef = React.useRef<HTMLDivElement | null>(null);
  const closeDrawerButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const viewModeButtonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const closeDrawer = React.useCallback(
    () => setDrawerOpen((open) => nextMobileFiltersOpenState(open, "close")),
    [],
  );

  const abortRef = React.useRef<AbortController | null>(null);
  const requestIdRef = React.useRef(0);
  const filtersRef = React.useRef(filters);
  filtersRef.current = filters;
  const viewModeRef = React.useRef(viewMode);
  viewModeRef.current = viewMode;
  const lastPushedUrlRef = React.useRef<string | null>(null);

  // Sync local state when Next.js delivers updated props from external navigation or Back/Forward.
  const initialFiltersKey = JSON.stringify(initialFilters);
  React.useEffect(() => {
    const incomingParams = buildSearchQueryParams(initialFilters, {
      includeView: true,
      viewMode: initialViewMode,
    });
    const incomingQs = incomingParams.toString();
    const incomingUrl = incomingQs ? `/zoeken?${incomingQs}` : "/zoeken";

    if (lastPushedUrlRef.current === incomingUrl) {
      lastPushedUrlRef.current = null;
      return;
    }

    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1;
    setLoading(false);
    setError(null);
    setErrorKind(null);
    setFilters(initialFilters);
    setLocations(initialLocations);
    setEffectiveDate(initialEffectiveDate);
    setViewMode(initialViewMode);
    setSelectedMapSlug((prev) => pickDefaultMapSlug(initialLocations, prev));
  }, [initialFiltersKey, initialViewMode, initialEffectiveDate, initialLocations]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  useFocusTrap({
    active: drawerOpen,
    containerRef: drawerRef,
    initialFocusRef: closeDrawerButtonRef,
    onEscape: closeDrawer,
  });

  const initialKey = React.useMemo(
    () => JSON.stringify({ initialFilters, initialEffectiveDate }),
    [initialFilters, initialEffectiveDate],
  );
  const prevInitialKeyRef = React.useRef(initialKey);

  React.useEffect(() => {
    if (prevInitialKeyRef.current !== initialKey) {
      prevInitialKeyRef.current = initialKey;
      setFilters(initialFilters);
      setLocations(initialLocations);
      setEffectiveDate(initialEffectiveDate);
      setSelectedMapSlug(initialLocations[0]?.slug ?? null);
    }
  }, [initialKey, initialFilters, initialLocations, initialEffectiveDate]);

  const runSearch = React.useCallback(
    async (next: SearchExplorerInitialState, nextView: SearchViewMode = viewModeRef.current) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestIdRef.current;

      setLoading(true);
      setError(null);
      setErrorKind(null);

      const apiParams = buildSearchQueryParams(next);
      const urlParams = buildSearchQueryParams(next, {
        includeView: true,
        viewMode: nextView,
      });
      const apiQs = apiParams.toString();
      const urlQs = urlParams.toString();
      const targetUrl = urlQs ? `/zoeken?${urlQs}` : "/zoeken";

      lastPushedUrlRef.current = targetUrl;
      React.startTransition(() => {
        router.replace(targetUrl, { scroll: false });
      });

      try {
        const res = await fetch(`/api/v1/locations${apiQs ? `?${apiQs}` : ""}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => ({}))) as {
          locations?: PublicLocationCard[];
          effectiveDate?: string | null;
          error?: { message?: string };
        };
        if (controller.signal.aborted || reqId !== requestIdRef.current) return;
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
        React.startTransition(() => {
          setLocations(nextList);
          setEffectiveDate(json.effectiveDate ?? null);
          setSelectedMapSlug((prev) => pickDefaultMapSlug(nextList, prev));
        });
      } catch (err) {
        if (controller.signal.aborted || reqId !== requestIdRef.current) return;
        const kind = classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        setErrorKind(kind);
        setError(err instanceof Error ? err.message : "Zoeken mislukt.");
      } finally {
        if (!controller.signal.aborted && reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [router],
  );

  function applyFilterPatch(patch: Partial<SearchExplorerInitialState>) {
    const next: SearchExplorerInitialState = { ...filtersRef.current, ...patch };
    setFilters(next);
    void runSearch(next);
  }

  function handleViewModeChange(nextView: SearchViewMode) {
    setViewMode(nextView);
    const urlParams = buildSearchQueryParams(filtersRef.current, {
      includeView: true,
      viewMode: nextView,
    });
    const urlQs = urlParams.toString();
    const targetUrl = urlQs ? `/zoeken?${urlQs}` : "/zoeken";
    lastPushedUrlRef.current = targetUrl;
    router.replace(targetUrl, { scroll: false });
  }

  function toggleFacility(slug: string) {
    const current = filtersRef.current;
    const exists = current.facilities.includes(slug);
    applyFilterPatch({
      facilities: exists
        ? current.facilities.filter((f) => f !== slug)
        : [...current.facilities, slug],
    });
  }

  function handleReset() {
    const clean: SearchExplorerInitialState = {
      q: "",
      city: "",
      date: "",
      durationMins: "",
      guests: "",
      minPriceEur: "",
      maxPriceEur: "",
      facilities: [],
      availableToday: false,
      sort: "recommended",
      lat: "",
      lng: "",
      radiusKm: "",
    };
    setFilters(clean);
    void runSearch(clean);
  }

  const hasGeoFilter = Boolean(filters.lat && filters.lng);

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
  if (hasGeoFilter) {
    activeChips.push({
      key: "geo",
      label: `Binnen ${filters.radiusKm || "35"} km van geselecteerde regio`,
      onClear: () =>
        applyFilterPatch({
          lat: "",
          lng: "",
          radiusKm: "",
          sort: filters.sort === "distance" ? "recommended" : filters.sort,
        }),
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
      label: formatDutchDuration(Number(filters.durationMins)),
      onClear: () => applyFilterPatch({ durationMins: "" }),
    });
  }
  if (filters.minPriceEur) {
    activeChips.push({
      key: "min-budget",
      label: `Vanaf € ${filters.minPriceEur}`,
      onClear: () => applyFilterPatch({ minPriceEur: "" }),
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
      minPriceEur: "",
      maxPriceEur: "",
      facilities: [],
      availableToday: true,
      sort: filters.sort === "distance" ? "recommended" : filters.sort,
      lat: "",
      lng: "",
      radiusKm: "",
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
    if (effectiveDate && isValidLocalDateString(effectiveDate)) {
      params.set("date", effectiveDate);
    }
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
        <div className="mx-auto max-w-6xl px-4 pb-8 pt-8 sm:px-6 sm:pt-10 md:pt-12">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0 space-y-2">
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

            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
              <div
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className="flex flex-wrap items-center gap-3"
              >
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
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-haspopup="dialog"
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
            role="search"
            aria-label="Zoek een privé sauna"
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(filters);
            }}
            className="mt-6 rounded-2xl border border-border-strong/70 bg-surface-elevated p-2 shadow-soft sm:mt-7"
          >
            <div className="grid gap-2 md:grid-cols-[1.5fr_1.15fr_0.75fr_0.75fr_0.85fr_auto] md:items-center md:gap-0 md:divide-x md:divide-border">
              {/* Place / postcode */}
              <div className="min-w-0 rounded-xl px-3 py-1.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze">
                <label
                  htmlFor="search-place"
                  className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted"
                >
                  Waar
                </label>
                <input
                  id="search-place"
                  type="text"
                  value={filters.q || filters.city}
                  onChange={(e) => setFilters({ ...filters, q: e.target.value, city: "" })}
                  placeholder="Stad, regio of postcode"
                  className="mt-0.5 min-h-[36px] w-full min-w-0 rounded bg-transparent text-base text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:min-h-[28px] sm:text-sm"
                />
              </div>

              {/* Date + Vandaag quick toggle */}
              <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border-t border-border/70 px-3 py-1.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:rounded-none md:border-t-0">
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
                    className="mt-0.5 min-h-[36px] w-full min-w-0 rounded bg-transparent text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:min-h-[28px] sm:text-sm"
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
                  className={`inline-flex min-h-[36px] shrink-0 items-center rounded-full border px-3 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:min-h-0 sm:px-2.5 sm:py-1 ${
                    filters.availableToday
                      ? "border-charcoal bg-charcoal text-surface-elevated"
                      : "border-bronze/40 bg-bronze-soft/70 text-bronze-ink hover:border-bronze"
                  }`}
                >
                  Vandaag
                </button>
              </div>

              {/* Guests */}
              <div className="min-w-0 rounded-xl border-t border-border/70 px-3 py-1.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:rounded-none md:border-t-0">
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
                  className="mt-0.5 min-h-[36px] w-full min-w-0 rounded bg-transparent text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:min-h-[28px] sm:text-sm"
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
              <div className="min-w-0 rounded-xl border-t border-border/70 px-3 py-1.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:rounded-none md:border-t-0">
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
                  className="mt-0.5 min-h-[36px] w-full min-w-0 rounded bg-transparent text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:min-h-[28px] sm:text-sm"
                >
                  <option value="">Alle</option>
                  <option value="120">2 uur</option>
                  <option value="180">3 uur</option>
                  <option value="240">4 uur</option>
                  {filters.durationMins &&
                  !["120", "180", "240"].includes(filters.durationMins) ? (
                    <option value={filters.durationMins}>
                      {formatDutchDuration(Number(filters.durationMins))}
                    </option>
                  ) : null}
                </select>
              </div>

              {/* Budget */}
              <div className="min-w-0 rounded-xl border-t border-border/70 px-3 py-1.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:rounded-none md:border-t-0">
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
                  className="mt-0.5 min-h-[36px] w-full min-w-0 rounded bg-transparent text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:min-h-[28px] sm:text-sm"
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
                  className="min-h-[44px] w-full rounded-xl md:w-auto"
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
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:py-3.5">
          {/* Scrollable facility chips */}
          <div
            className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-0.5 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:pb-0"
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
                  className={`inline-flex min-h-[40px] shrink-0 items-center rounded-full border px-3.5 text-xs font-medium transition-colors lg:min-h-[34px] ${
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
              aria-haspopup="dialog"
              onClick={() =>
                setDrawerOpen((open) => nextMobileFiltersOpenState(open, "toggle"))
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-border-strong bg-surface-elevated px-3.5 text-xs font-medium text-charcoal transition-colors hover:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 lg:h-9 lg:min-h-0"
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
                  sort: e.target.value as LocationSortOption,
                })
              }
              className="min-h-[44px] rounded-full border border-border-strong bg-surface-elevated px-3.5 text-base font-medium text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:text-xs lg:h-9 lg:min-h-0"
            >
              <option value="recommended">Aanbevolen</option>
              {hasGeoFilter || filters.sort === "distance" ? (
                <option value="distance">Afstand: dichtstbij</option>
              ) : null}
              <option value="price_asc">Prijs: laag → hoog</option>
              <option value="price_desc">Prijs: hoog → laag</option>
              <option value="rating">Best beoordeeld</option>
            </select>

            <div
              className="inline-flex min-h-[44px] rounded-full border border-border-strong bg-surface-elevated p-0.5 lg:min-h-0"
              role="group"
              aria-label={filterLabels.viewModeAria}
            >
              {(
                [
                  { id: "list", label: "Lijst" },
                  { id: "map", label: "Kaart" },
                ] as const
              ).map((mode, index) => {
                const active = viewMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    ref={(el) => {
                      viewModeButtonRefs.current[index] = el;
                    }}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleViewModeChange(mode.id)}
                    onKeyDown={(e) => {
                      const nextIdx = getNextRovingIndex(e.key, index, 2, "horizontal");
                      if (nextIdx === null) return;
                      e.preventDefault();
                      const nextMode = nextIdx === 0 ? "list" : "map";
                      handleViewModeChange(nextMode);
                      viewModeButtonRefs.current[nextIdx]?.focus();
                    }}
                    className={`inline-flex min-h-[38px] items-center rounded-full px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 lg:min-h-0 lg:py-1 ${
                      active
                        ? "bg-charcoal text-surface-elevated"
                        : "text-charcoal-soft hover:text-charcoal"
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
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
                aria-label={`Verwijder filter ${chip.label}`}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-surface px-3 text-xs font-medium text-charcoal transition-colors hover:bg-surface-muted lg:min-h-0 lg:py-1"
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
              className="ml-1 inline-flex min-h-[36px] items-center text-xs font-medium text-bronze-ink underline-offset-4 hover:underline lg:min-h-0"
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
              {locations.map((loc, idx) => (
                <LocationEditorialRow
                  key={loc.id}
                  location={loc}
                  effectiveDate={effectiveDate}
                  buildDetailHref={buildLocationHref}
                  compact
                  priority={idx < 2}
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
            {locations.map((loc, idx) => (
              <LocationEditorialRow
                key={loc.id}
                location={loc}
                effectiveDate={effectiveDate}
                buildDetailHref={buildLocationHref}
                priority={idx < 2}
              />
            ))}
          </div>
        )}
      </div>

      {/* Mobile bottom-sheet & desktop slide-over "Alle filters" drawer */}
      {drawerOpen ? (
        <div
          id={SEARCH_FILTERS_PANEL_ID}
          ref={drawerRef}
          tabIndex={-1}
          className="fixed inset-0 z-50 flex items-end bg-charcoal/40 outline-none backdrop-blur-[2px] focus:outline-none md:items-stretch md:justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={filterLabels.filtersPanelAria}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeDrawer();
            }
          }}
        >
          <div className="flex max-h-[88dvh] w-full flex-col rounded-t-2xl border-t border-border bg-canvas shadow-2xl md:h-full md:max-h-none md:max-w-md md:rounded-none md:border-l md:border-t-0">
            <div className="flex justify-center pt-2.5 md:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border-strong" />
            </div>

            <div className="safe-top flex items-center justify-between border-b border-border px-5 py-4 sm:px-6 sm:py-5">
              <div>
                <h2 className="font-serif text-2xl font-normal text-charcoal">
                  {filterLabels.filters}
                </h2>
                <p className="text-xs text-ink-muted">
                  {locations.length} {locations.length === 1 ? "locatie" : "locaties"} beschikbaar
                </p>
              </div>
              <button
                ref={closeDrawerButtonRef}
                type="button"
                onClick={closeDrawer}
                aria-label={filterLabels.closeFilters}
                className="inline-flex min-h-[44px] items-center rounded-full border border-border-strong px-3.5 text-xs font-medium text-charcoal hover:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 sm:min-h-[36px]"
              >
                {filterLabels.closeFilters}
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6">
              <div className="space-y-2">
                <Label htmlFor="drawer-q">Plaats, regio of postcode</Label>
                <Input
                  id="drawer-q"
                  value={filters.q || filters.city}
                  onChange={(e) => setFilters({ ...filters, q: e.target.value, city: "" })}
                  placeholder="Bijv. Utrecht, 1017, Eindhoven"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_CITIES.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => setFilters({ ...filters, q: city, city })}
                      className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-surface/60 px-3 text-[11px] text-charcoal-soft hover:border-charcoal hover:text-charcoal sm:min-h-0 sm:px-2.5 sm:py-1"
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
                <label
                  htmlFor="drawer-available-today"
                  className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-md pt-1 text-sm text-charcoal focus-within:ring-2 focus-within:ring-bronze"
                >
                  <input
                    id="drawer-available-today"
                    type="checkbox"
                    checked={filters.availableToday}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        availableToday: e.target.checked,
                        date: e.target.checked
                          ? todayAmsterdam
                          : filters.date === todayAmsterdam
                            ? ""
                            : filters.date,
                      })
                    }
                    className="h-5 w-5 shrink-0 accent-[var(--ps-bronze)] focus-visible:outline-none sm:h-4 sm:w-4"
                  />
                  <span>Alleen vandaag beschikbare suites tonen</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-border pt-5">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="drawer-guests">Aantal gasten</Label>
                  <select
                    id="drawer-guests"
                    value={filters.guests}
                    onChange={(e) => setFilters({ ...filters, guests: e.target.value })}
                    className="flex h-11 w-full min-w-0 rounded-md border border-border-strong bg-surface-elevated px-3 text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:h-10 sm:text-sm"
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

                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="drawer-duration">Verblijfsduur</Label>
                  <select
                    id="drawer-duration"
                    value={filters.durationMins}
                    onChange={(e) => setFilters({ ...filters, durationMins: e.target.value })}
                    className="flex h-11 w-full min-w-0 rounded-md border border-border-strong bg-surface-elevated px-3 text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:h-10 sm:text-sm"
                  >
                    <option value="">Alle</option>
                    <option value="120">2 uur</option>
                    <option value="180">3 uur</option>
                    <option value="240">4 uur</option>
                    {filters.durationMins &&
                    !["120", "180", "240"].includes(filters.durationMins) ? (
                      <option value={filters.durationMins}>
                        {formatDutchDuration(Number(filters.durationMins))}
                      </option>
                    ) : null}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-border pt-5">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="drawer-min-price">Minimum prijs (€)</Label>
                  <Input
                    id="drawer-min-price"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={filters.minPriceEur}
                    onChange={(e) => setFilters({ ...filters, minPriceEur: e.target.value })}
                    placeholder="Bijv. 80"
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="drawer-max-price">Maximum prijs (€)</Label>
                  <Input
                    id="drawer-max-price"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={filters.maxPriceEur}
                    onChange={(e) => setFilters({ ...filters, maxPriceEur: e.target.value })}
                    placeholder="Bijv. 150"
                  />
                </div>
              </div>

              <fieldset className="space-y-3 border-t border-border pt-5">
                <legend className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  Faciliteiten
                </legend>
                <div
                  role="group"
                  aria-label={filterLabels.facilitiesFilterAria}
                  className="flex flex-wrap gap-2"
                >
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
                        className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-medium transition-colors sm:min-h-[34px] ${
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
              </fieldset>
            </div>

            <div className="safe-bottom-bar flex items-center justify-between gap-3 border-t border-border bg-surface/50 px-5 pt-3.5 sm:px-6 sm:pt-4">
              <button
                type="button"
                onClick={() => {
                  handleReset();
                  setDrawerOpen((open) => nextMobileFiltersOpenState(open, "reset"));
                }}
                className="inline-flex min-h-[44px] items-center text-xs font-medium text-ink-muted underline-offset-4 hover:text-charcoal hover:underline"
              >
                {filterLabels.clearAll}
              </button>
              <Button
                type="button"
                variant="charcoal"
                className="min-h-[44px]"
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
