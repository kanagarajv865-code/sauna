import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EUROPE_AMSTERDAM_TZ, parseEnv, utcToLocalDateString } from "@privesauna/shared";
import { SearchExplorer } from "@/components/storefront/search-explorer";
import { buildLocaleAlternates, buildLocalizedUrl, resolveAppLocale } from "@/i18n/urls";
import { searchPublicLocations } from "@/lib/storefront";
import { parseSearchPageParams } from "@/lib/storefront-shared";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = resolveAppLocale(rawLocale);
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, locale, "/zoeken");
  return {
    title: "Privé sauna's zoeken met live beschikbaarheid | EigenSauna",
    description:
      "Vergelijk en filter privé sauna suites door heel Nederland op stad, datum, faciliteiten en transparante all-in prijzen.",
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, "/zoeken"),
    },
    openGraph: {
      title: "Privé sauna's zoeken met live beschikbaarheid | EigenSauna",
      description:
        "Vergelijk en filter privé sauna suites door heel Nederland op stad, datum, faciliteiten en transparante all-in prijzen.",
      url: canonical,
      siteName: "EigenSauna",
      type: "website",
    },
  };
}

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
