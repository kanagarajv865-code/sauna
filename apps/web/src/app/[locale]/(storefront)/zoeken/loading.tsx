import { getTranslations } from "next-intl/server";
import { SearchPageSkeleton } from "@/components/storefront/states";

export default async function SearchLoading() {
  const t = await getTranslations("states.loading");
  return <SearchPageSkeleton label={t("search")} />;
}
