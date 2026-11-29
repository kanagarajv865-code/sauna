"use client";

import * as React from "react";
import { formatEuroCents } from "@privesauna/shared/money";
import { Link } from "@/i18n/navigation";
import { VenueVisual } from "./venue-visual";
import {
  CANCELLATION_POLICY_SUMMARY,
  formatDepositLabel,
  formatDurationLabel,
  formatShortDutchDate,
  getFacilityLabel,
  type PublicLocationCard,
} from "@/lib/storefront-shared";

export interface LocationEditorialRowProps {
  location: PublicLocationCard;
  effectiveDate?: string | null;
  buildDetailHref?: (slug: string, time?: string) => string;
  compact?: boolean;
  priority?: boolean;
  highlighted?: boolean;
  onHighlight?: (slug: string | null) => void;
  onSelectMap?: (slug: string) => void;
}

export const LocationEditorialRow = React.memo(function LocationEditorialRow({
  location,
  effectiveDate = null,
  buildDetailHref,
  compact = false,
  priority = false,
  highlighted = false,
  onHighlight,
  onSelectMap,
}: LocationEditorialRowProps) {
  const detailHref = buildDetailHref
    ? buildDetailHref(location.slug)
    : `/sauna/${location.slug}${effectiveDate ? `?date=${effectiveDate}` : ""}`;
  const policyTitle =
    CANCELLATION_POLICY_SUMMARY[location.cancellationPolicyType]?.title ?? null;
  const depositLabel = formatDepositLabel(location.depositBps);

  const extraSlotCount =
    location.availableSlotCount !== null && location.previewSlots.length > 0
      ? Math.max(0, location.availableSlotCount - location.previewSlots.length)
      : 0;

  return (
    <article
      onMouseEnter={() => onHighlight?.(location.slug)}
      onMouseLeave={() => onHighlight?.(null)}
      onFocus={() => onHighlight?.(location.slug)}
      className={`group relative transition-colors duration-200 ${
        compact ? "py-5" : "py-7 sm:py-8"
      } ${
        highlighted
          ? "-mx-3 rounded-xl bg-surface/75 px-3 sm:-mx-4 sm:px-4"
          : ""
      }`}
    >
      <div
        className={`grid gap-5 ${
          compact
            ? "sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-5"
            : "md:grid-cols-[310px_minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)] md:gap-8"
        }`}
      >
        {/* Visual column — clean, borderless architectural frame */}
        <Link
          href={detailHref}
          tabIndex={-1}
          aria-hidden="true"
          className={`relative block overflow-hidden rounded-xl bg-surface ${
            compact ? "aspect-[4/3] sm:h-40 sm:aspect-auto" : "aspect-[16/10] md:aspect-[4/3]"
          }`}
        >
          <VenueVisual
            slug={location.slug}
            label={location.name}
            imageUrl={location.coverImageUrl}
            priority={priority}
            sizes={
              compact
                ? "(min-width: 640px) 200px, 100vw"
                : "(min-width: 1024px) 340px, (min-width: 768px) 310px, 100vw"
            }
            className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
            <span className="rounded-full bg-canvas/90 px-2.5 py-1 text-[11px] font-medium tracking-wide text-charcoal backdrop-blur-sm">
              {location.city}
              {location.distanceKm !== null ? ` · ${location.distanceKm.toFixed(1)} km` : ""}
            </span>
            {depositLabel ? (
              <span className="rounded-full bg-charcoal/80 px-2.5 py-1 text-[11px] font-medium tabular-nums text-canvas backdrop-blur-sm">
                {depositLabel}
              </span>
            ) : null}
          </div>
        </Link>

        {/* Editorial content column */}
        <div className="flex min-w-0 flex-col justify-between gap-4">
          <div className="space-y-2.5">
            {/* Eyebrow meta line */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-muted">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-charcoal-soft">
                  {location.province ? `${location.city}, ${location.province}` : location.city}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {location.suiteCount} {location.suiteCount === 1 ? "privé suite" : "privé suites"}
                </span>
                <span aria-hidden="true">·</span>
                <span>tot {location.maxGuests} gasten</span>
              </div>

              <div className="flex items-center gap-2">
                {location.reviewCount > 0 ? (
                  <span
                    className="inline-flex items-center gap-1 font-medium text-charcoal"
                    aria-label={`Beoordeling ${location.ratingAvg.toFixed(1)} van 5 op basis van ${location.reviewCount} reviews`}
                  >
                    <span className="text-bronze" aria-hidden="true">
                      ★
                    </span>
                    <span className="tabular-nums">{location.ratingAvg.toFixed(1)}</span>
                    <span className="font-normal text-ink-muted">({location.reviewCount})</span>
                  </span>
                ) : (
                  <span className="text-[11px] uppercase tracking-[0.14em] text-bronze-ink">
                    Nieuw bij EigenSauna
                  </span>
                )}
              </div>
            </div>

            {/* Title */}
            <div className="flex items-start justify-between gap-3">
              <h2
                className={`font-serif font-normal tracking-tight text-charcoal ${
                  compact ? "text-xl leading-snug" : "text-2xl leading-snug sm:text-[1.65rem]"
                }`}
              >
                <Link
                  href={detailHref}
                  className="transition-colors hover:text-bronze"
                >
                  {location.name}
                </Link>
              </h2>
              {onSelectMap ? (
                <button
                  type="button"
                  onClick={() => onSelectMap(location.slug)}
                  className="shrink-0 text-xs text-ink-muted underline-offset-4 transition-colors hover:text-charcoal hover:underline"
                >
                  Op kaart
                </button>
              ) : null}
            </div>

            {/* Concise editorial summary */}
            {location.summary ? (
              <p
                className={`text-sm leading-relaxed text-ink-muted ${
                  compact ? "line-clamp-2" : "line-clamp-2 max-w-2xl"
                }`}
              >
                {location.summary}
              </p>
            ) : null}

            {/* Calm typographic facilities line (no badge soup) */}
            {location.facilities.length > 0 ? (
              <p className="text-xs tracking-wide text-charcoal-soft">
                {location.facilities
                  .slice(0, compact ? 4 : 6)
                  .map((slug) => getFacilityLabel(slug))
                  .join("  ·  ")}
              </p>
            ) : null}
          </div>

          {/* Live time-slot preview strip when a date is active */}
          {effectiveDate && location.availableSlotCount !== null ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
              <span className="text-xs font-medium text-sage">
                Vrij op {formatShortDutchDate(effectiveDate)}
              </span>
              {location.previewSlots.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {location.previewSlots.map((time) => (
                    <Link
                      key={time}
                      href={
                        buildDetailHref
                          ? buildDetailHref(location.slug, time)
                          : `/sauna/${location.slug}?date=${effectiveDate}&time=${encodeURIComponent(time)}`
                      }
                      className="rounded-md border border-border-strong/80 bg-surface-elevated px-2.5 py-1 text-xs font-medium tabular-nums text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-surface-elevated"
                    >
                      {time}
                    </Link>
                  ))}
                  {extraSlotCount > 0 ? (
                    <Link
                      href={detailHref}
                      className="px-1.5 py-1 text-xs text-ink-muted transition-colors hover:text-charcoal"
                    >
                      +{extraSlotCount} meer
                    </Link>
                  ) : null}
                </div>
              ) : (
                <span className="text-xs text-ink-muted">
                  {location.availableSlotCount} tijdslots beschikbaar
                  {location.earliestSlotTime ? ` vanaf ${location.earliestSlotTime}` : ""}
                </span>
              )}
            </div>
          ) : null}

          {/* Bottom baseline: calm policy cue + transparent all-in price & CTA */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border/60 pt-3.5">
            <div className="text-xs text-ink-muted">
              {policyTitle ? <span>{policyTitle}</span> : null}
              {policyTitle && location.cleaningBufferMins > 0 ? (
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
              ) : null}
              {location.cleaningBufferMins > 0 ? (
                <span className="tabular-nums">
                  {location.cleaningBufferMins} min. schoonmaakbuffer
                </span>
              ) : null}
            </div>

            <div className="flex items-end gap-5">
              <div className="text-right">
                <p className="text-[11px] text-ink-muted">
                  {formatDurationLabel(location.minDurationMins)} · {location.includedGuests} gasten ·
                  all-in
                </p>
                <p
                  className={`font-serif tabular-nums text-charcoal ${
                    compact ? "text-xl" : "text-2xl"
                  }`}
                >
                  {formatEuroCents(location.minPriceCents)}
                </p>
              </div>

              <Link
                href={detailHref}
                className="inline-flex items-center gap-1.5 rounded-full bg-charcoal px-4 py-2 text-xs font-medium text-surface-elevated transition-colors hover:bg-charcoal-soft"
              >
                <span>{effectiveDate ? "Kies tijd" : "Bekijk suites"}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
});
