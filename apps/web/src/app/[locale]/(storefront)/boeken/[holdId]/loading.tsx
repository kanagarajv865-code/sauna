import { getTranslations } from "next-intl/server";
import { CheckoutSkeleton } from "@/components/storefront/states";

export default async function CheckoutLoading() {
  const t = await getTranslations("states.loading");
  return <CheckoutSkeleton label={t("checkout")} />;
}
