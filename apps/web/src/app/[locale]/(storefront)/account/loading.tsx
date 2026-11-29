import { getTranslations } from "next-intl/server";
import { AccountPageSkeleton } from "@/components/storefront/states";

export default async function AccountLoading() {
  const t = await getTranslations("states.loading");
  return <AccountPageSkeleton label={t("account")} />;
}
