import { getTranslations } from "next-intl/server";
import { EUROPE_AMSTERDAM_TZ, utcToLocalDateString } from "@privesauna/shared";
import {
  SearchExplorer,
  type SearchExplorerInitialState,
} from "@/components/storefront/search-explorer";
import { searchPublicLocations } from "@/lib/storefront";

export const dynamic = "force-dynamic";

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = firstParam(sp.q).trim();
  const city = firstParam(sp.city).trim();
  const date = firstParam(sp.date).trim();
  const durationMins = firstParam(sp.duration_mins).trim();
  const guests = firstParam(sp.guests).trim();
  const maxPriceCentsStr = firstParam(sp.max_price_cents).trim();
  const facilitiesRaw = firstParam(sp.facilities).trim();
  const availableToday = firstParam(sp.available_today) === "true";
  const sortRaw = firstParam(sp.sort);
  const sort: SearchExplorerInitialState["sort"] =
    sortRaw === "price_asc" || sortRaw === "price_desc" || sortRaw === "rating"
      ? sortRaw
      : "recommended";

  const facilities = facilitiesRaw
    ? facilitiesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const durationNum = durationMins ? Number(durationMins) : undefined;
  const guestsNum = guests ? Number(guests) : undefined;
  const maxPriceCentsNum = maxPriceCentsStr ? Number(maxPriceCentsStr) : undefined;

  const [result, searchT] = await Promise.all([
    searchPublicLocations({
      ...(q ? { q } : {}),
      ...(city ? { city } : {}),
      ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}),
      ...(durationNum && Number.isInteger(durationNum) ? { durationMins: durationNum } : {}),
      ...(guestsNum && Number.isInteger(guestsNum) ? { guests: guestsNum } : {}),
      ...(maxPriceCentsNum && Number.isInteger(maxPriceCentsNum)
        ? { maxPriceCents: maxPriceCentsNum }
        : {}),
      ...(facilities.length > 0 ? { facilities } : {}),
      ...(availableToday ? { availableToday: true } : {}),
      sort,
    }),
    getTranslations("search"),
  ]);

  const todayAmsterdam = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);

  const initialFilters: SearchExplorerInitialState = {
    q: q || city,
    city,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
    durationMins,
    guests,
    maxPriceEur:
      maxPriceCentsNum && Number.isFinite(maxPriceCentsNum)
        ? String(Math.round(maxPriceCentsNum / 100))
        : "",
    facilities,
    availableToday,
    sort,
  };

  return (
    <SearchExplorer
      initialLocations={result.locations}
      initialEffectiveDate={result.effectiveDate}
      initialFilters={initialFilters}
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
