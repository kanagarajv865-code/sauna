"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";

export interface ActiveFilterChip {
  id: string;
  label: string;
  onRemove: () => void;
}

const QUICK_CITIES = [
  { label: "Amsterdam", href: "/regio/amsterdam" },
  { label: "Utrecht", href: "/regio/utrecht" },
  { label: "Veluwe", href: "/regio/veluwe" },
  { label: "Rotterdam", href: "/regio/rotterdam" },
] as const;

export function SearchNoResultsState({
  activeFilters,
  onResetAll,
  onSelectAvailableToday,
}: {
  activeFilters: ActiveFilterChip[];
  onResetAll: () => void;
  onSelectAvailableToday: () => void;
}) {
  const t = useTranslations("states.searchNoResults");

  return (
    <section
      role="status"
      aria-live="polite"
      className="overflow-hidden rounded-2xl border border-border-strong/70 bg-surface-elevated shadow-[var(--ps-shadow-soft)]"
    >
      <div className="h-[2px] w-full bg-gradient-to-r from-bronze via-bronze/40 to-transparent" />

      <div className="grid lg:grid-cols-[1.35fr_0.85fr]">
        <div className="space-y-6 p-7 sm:p-9">
          <div className="space-y-3">
            <div className="type-kicker inline-flex items-center gap-2.5 text-bronze-ink">
              <span className="h-px w-5 bg-bronze" aria-hidden="true" />
              <span>{t("kicker")}</span>
            </div>

            <h2 className="type-heading text-2xl font-normal text-charcoal sm:text-3xl">
              {t("title")}{" "}
              <span className="type-editorial-italic text-bronze-ink">{t("titleAccent")}</span>
            </h2>

            <p className="type-lead max-w-xl text-sm text-ink-muted sm:text-[0.95rem]">
              {t("description")}
            </p>
          </div>

          {activeFilters.length > 0 ? (
            <div className="space-y-2.5 border-t border-border/80 pt-5">
              <p className="type-kicker text-[0.68rem] text-ink-muted">
                {t("activeFiltersLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeFilters.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onRemove}
                    aria-label={`${t("removeFilterAria")}: ${chip.label}`}
                    className="group inline-flex items-center gap-2 rounded-full border border-border-strong bg-canvas px-3 py-1.5 text-xs font-medium text-charcoal transition-colors hover:border-bronze hover:bg-bronze-soft/50"
                  >
                    <span>{chip.label}</span>
                    <span
                      aria-hidden="true"
                      className="text-ink-muted transition-colors group-hover:text-charcoal"
                    >
                      ×
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="button" variant="charcoal" onClick={onResetAll}>
              {t("clearFiltersCta")}
            </Button>
            <Button type="button" variant="outline" onClick={onSelectAvailableToday}>
              {t("availableTodayCta")}
            </Button>
          </div>
        </div>

        <aside className="flex flex-col justify-between gap-6 border-t border-border/80 bg-surface/65 p-7 sm:p-9 lg:border-l lg:border-t-0">
          <div className="space-y-3">
            <p className="type-kicker text-[0.68rem] text-charcoal-soft">
              {t("suggestionsHeading")}
            </p>
            <p className="text-xs leading-relaxed text-ink-muted">{t("suggestionsBody")}</p>
            <ul className="divide-y divide-border/80 border-y border-border/80 pt-1">
              {QUICK_CITIES.map((city) => (
                <li key={city.href}>
                  <Link
                    href={city.href}
                    className="group flex items-center justify-between py-2.5 text-sm text-charcoal transition-colors hover:text-bronze-ink"
                  >
                    <span className="font-serif text-[1.02rem]">{city.label}</span>
                    <span
                      aria-hidden="true"
                      className="text-xs text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-bronze"
                    >
                      →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <button
            type="button"
            onClick={onResetAll}
            className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-bronze-ink underline-offset-4 hover:underline"
          >
            <span>{t("browseAllLink")}</span>
            <span aria-hidden="true">→</span>
          </button>
        </aside>
      </div>
    </section>
  );
}
