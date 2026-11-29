"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@privesauna/ui";
import { EUROPE_AMSTERDAM_TZ, formatAmsterdamDateTime, formatIsoLocalDate } from "@privesauna/shared/format";
import { Link } from "@/i18n/navigation";

export interface ExpiredHoldSummary {
  locationName: string;
  locationSlug: string;
  locationCity: string;
  suiteName: string;
  guestStartUtc: string;
  durationMins: number;
  guestCount: number;
}

export function ExpiredHoldState({
  hold,
  missing = false,
}: {
  hold?: ExpiredHoldSummary | null;
  missing?: boolean;
}) {
  const t = useTranslations("states.expiredHold");

  const preferredDate = hold
    ? formatIsoLocalDate(new Date(hold.guestStartUtc), EUROPE_AMSTERDAM_TZ)
    : null;
  const retryHref = hold
    ? `/sauna/${hold.locationSlug}${preferredDate ? `?date=${encodeURIComponent(preferredDate)}` : ""}`
    : "/zoeken";

  const durationHours = hold ? Number((hold.durationMins / 60).toFixed(1)) : null;

  return (
    <section
      role="status"
      aria-live="polite"
      className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-border-strong bg-surface-elevated shadow-[var(--ps-shadow-soft)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ochre-border bg-ochre-soft px-6 py-4 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-ochre" aria-hidden="true" />
          <span className="type-kicker text-[0.68rem] text-charcoal">{t("kicker")}</span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-charcoal-soft">{t("timerLabel")}</span>
          <span className="type-numeric rounded-md border border-ochre-border bg-surface-elevated px-2.5 py-0.5 font-mono text-sm font-medium text-charcoal">
            00:00
          </span>
        </div>
      </div>

      <div className="space-y-7 p-6 sm:p-9">
        <div className="space-y-3">
          <h1 className="type-display text-3xl font-normal text-charcoal sm:text-4xl">
            {missing ? (
              t("missingTitle")
            ) : (
              <>
                {t("title")}{" "}
                <span className="type-editorial-italic text-bronze-ink">{t("titleAccent")}</span>
              </>
            )}
          </h1>
          <p className="type-lead max-w-2xl text-sm text-charcoal-soft sm:text-base">
            {missing ? t("missingDescription") : t("description")}
          </p>
        </div>

        {hold ? (
          <div className="rounded-xl border border-border bg-canvas/85 px-5 py-4">
            <p className="type-kicker text-[0.66rem] text-ink-muted">{t("summaryHeading")}</p>
            <dl className="mt-3 divide-y divide-border/75 text-sm">
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-xs text-ink-muted">{t("summaryVenue")}</dt>
                <dd className="text-right font-medium text-charcoal">
                  {hold.locationName} · {hold.locationCity}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-xs text-ink-muted">{t("summarySuite")}</dt>
                <dd className="text-right text-charcoal">{hold.suiteName}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-xs text-ink-muted">{t("summaryArrival")}</dt>
                <dd className="type-numeric text-right text-charcoal">
                  {formatAmsterdamDateTime(new Date(hold.guestStartUtc))}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-xs text-ink-muted">{t("summaryDuration")}</dt>
                <dd className="type-numeric text-right text-charcoal">
                  {durationHours} {t("hoursUnit")} · {hold.guestCount}{" "}
                  {hold.guestCount === 1 ? t("guestSingular") : t("guestPlural")}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}

        <div className="flex flex-col gap-4 border-t border-border/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-md text-xs leading-relaxed text-ink-muted">{t("reassurance")}</p>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="charcoal">
              <Link href={retryHref}>{t("pickNewSlotCta")}</Link>
            </Button>
            {hold ? (
              <Button asChild variant="outline">
                <Link href="/zoeken">{t("browseAllCta")}</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
