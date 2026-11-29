import { getTranslations } from "next-intl/server";
import { StorefrontNotFoundState } from "@/components/storefront/states";

export default async function StorefrontNotFoundPage() {
  const t = await getTranslations("states.notFound");

  return (
    <StorefrontNotFoundState
      labels={{
        numeral: t("numeral"),
        kicker: t("kicker"),
        title: t("title"),
        titleAccent: t("titleAccent"),
        description: t("description"),
        primaryCta: t("primaryCta"),
        secondaryCta: t("secondaryCta"),
        directoryLabel: t("directoryLabel"),
        linkSearchTitle: t("linkSearchTitle"),
        linkSearchBody: t("linkSearchBody"),
        linkTodayTitle: t("linkTodayTitle"),
        linkTodayBody: t("linkTodayBody"),
        linkVoucherTitle: t("linkVoucherTitle"),
        linkVoucherBody: t("linkVoucherBody"),
      }}
    />
  );
}
