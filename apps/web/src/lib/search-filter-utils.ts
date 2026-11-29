export const SEARCH_FILTERS_PANEL_ID = "search-filters-panel";

export interface SearchFilterCountsInput {
  q: string;
  date: string;
  durationMins: string;
  guests: string;
  maxPriceEur: string;
  facilities: string[];
  availableToday: boolean;
}

export interface SearchFilterToggleLabels {
  filters: string;
  hideFilters: string;
  filtersPanelAria: string;
  facilitiesFilterAria: string;
  sortResultsAria: string;
  viewModeAria: string;
  closeFilters: string;
  clearAll: string;
  applyFilters: string;
}

export const DEFAULT_SEARCH_FILTER_LABELS: SearchFilterToggleLabels = {
  filters: "Filters",
  hideFilters: "Verberg filters",
  filtersPanelAria: "Zoekfilters",
  facilitiesFilterAria: "Filter op faciliteiten",
  sortResultsAria: "Sorteer resultaten",
  viewModeAria: "Weergave",
  closeFilters: "Filters sluiten",
  clearAll: "Wis alles",
  applyFilters: "Filters toepassen",
};

export function countActiveSearchFilters(filters: SearchFilterCountsInput): number {
  return (
    (filters.q.trim() ? 1 : 0) +
    (filters.date || filters.availableToday ? 1 : 0) +
    (filters.durationMins ? 1 : 0) +
    (filters.guests ? 1 : 0) +
    (filters.maxPriceEur ? 1 : 0) +
    filters.facilities.length
  );
}

export function formatMobileFiltersToggleLabel({
  isOpen,
  activeCount,
  labels,
}: {
  isOpen: boolean;
  activeCount: number;
  labels: Pick<SearchFilterToggleLabels, "filters" | "hideFilters">;
}): string {
  if (isOpen) {
    return labels.hideFilters;
  }
  return activeCount > 0 ? `${labels.filters} (${activeCount})` : labels.filters;
}

export function getMobileFilterToggleAriaProps(
  isOpen: boolean,
  panelId: string = SEARCH_FILTERS_PANEL_ID,
): { "aria-expanded": boolean; "aria-controls": string } {
  return {
    "aria-expanded": isOpen,
    "aria-controls": panelId,
  };
}

export function nextMobileFiltersOpenState(
  currentOpen: boolean,
  action: "toggle" | "apply" | "reset" | "close",
): boolean {
  if (action === "toggle") {
    return !currentOpen;
  }
  return false;
}
