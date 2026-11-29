import { getTranslations } from "next-intl/server";
import { EUROPE_AMSTERDAM_TZ, utcToLocalDateString } from "@privesauna/shared";
import { SearchExplorer } from "@/components/storefront/search-explorer";
import { searchPublicLocations } from "@/lib/storefront";
import { parseSearchPageParams } from "@/lib/storefront-shared";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const { filters, initialState, initialViewMode } = parseSearchPageParams(sp);

  const [result, searchT] = await Promise.all([
    searchPublicLocations(filters),
    getTranslations("search"),
  ]);
  const todayAmsterdam = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);

  return (
    <SearchExplorer
      initialLocations={result.locations}
      initialEffectiveDate={result.effectiveDate}
      initialFilters={initialState}
      initialViewMode={initialViewMode}
      todayAmsterdam={todayAmsterdam}
      filterLabels={{
        filters: searchT("filters"),
        hideFilters: searchT("hideFilters"),
        filtersPanelAria: searchT("filtersPanelAria"),
        facilitiesFilterAria: searchT("facilitiesFilterAria"),
        sortResultsAria: searchT("sortResultsAria"),
        viewModeAria: searchT("viewModeAria"),
        closeFilters: searchT("closeFilters"),
        clearAll: searchT("clearAll"),
        applyFilters: searchT("applyFilters"),
      }}
    />
  );
}
