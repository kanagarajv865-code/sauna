import { getTranslations } from "next-intl/server";
import { BookingStatusSkeleton } from "@/components/storefront/states";

export default async function BookingDetailLoading() {
  const t = await getTranslations("states.loading");
  return <BookingStatusSkeleton label={t("booking")} />;
}
