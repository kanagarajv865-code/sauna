"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";

export function LocaleSwitcher() {
  const currentLocale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  function handleSelect(nextLocale: AppLocale) {
    router.replace(pathname, { locale: nextLocale });
  }

  return (
    <div
      className="inline-flex items-center rounded-full border border-border bg-surface p-0.5 text-xs"
      role="group"
      aria-label="Taal / Language"
    >
      {routing.locales.map((loc) => {
        const active = loc === currentLocale;
        return (
          <button
            key={loc}
            type="button"
            onClick={() => handleSelect(loc)}
            className={
              active
                ? "rounded-full bg-charcoal px-2.5 py-1 font-medium uppercase text-canvas transition-colors"
                : "rounded-full px-2.5 py-1 font-medium uppercase text-ink-muted hover:text-charcoal transition-colors"
            }
          >
            {loc}
          </button>
        );
      })}
    </div>
  );
}
