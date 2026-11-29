import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BrandMark } from "@/components/brand-mark";
import { StorefrontNotFoundState } from "@/components/storefront/states";

export default async function LocaleNotFoundPage() {
  const [brand, t] = await Promise.all([
    getTranslations("brand"),
    getTranslations("states.notFound"),
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="border-b border-border bg-canvas/95">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/">
            <BrandMark name={brand("name")} />
          </Link>
        </div>
      </header>
      <main className="flex-1">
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
      </main>
    </div>
  );
}
