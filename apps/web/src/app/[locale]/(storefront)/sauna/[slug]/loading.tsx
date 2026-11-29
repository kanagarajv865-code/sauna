import { getTranslations } from "next-intl/server";
import { VenueDetailSkeleton } from "@/components/storefront/states";

export default async function VenueDetailLoading() {
  const t = await getTranslations("states.loading");
  return <VenueDetailSkeleton label={t("venue")} />;
}
