"use client";

import * as React from "react";
import { formatEuroCents } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { VenueVisual } from "./venue-visual";
import {
  formatDurationLabel,
  projectNetherlandsPercent,
  type PublicLocationCard,
} from "@/lib/storefront-shared";

const REFERENCE_CITIES = [
  { name: "Groningen", lat: 53.2194, lng: 6.5665 },
  { name: "Amsterdam", lat: 52.3676, lng: 4.9041 },
  { name: "Utrecht", lat: 52.0907, lng: 5.1214 },
  { name: "Rotterdam", lat: 51.9244, lng: 4.4777 },
  { name: "Arnhem", lat: 51.9851, lng: 5.8987 },
  { name: "Eindhoven", lat: 51.4416, lng: 5.4697 },
  { name: "Maastricht", lat: 50.8514, lng: 5.691 },
] as const;

export function NetherlandsMapPanel({
  locations,
  effectiveDate,
  buildDetailHref,
  selectedSlug,
  hoveredSlug,
  onSelect,
  onHover,
}: {
  locations: PublicLocationCard[];
  effectiveDate: string | null;
  buildDetailHref?: (slug: string) => string;
  selectedSlug: string | null;
  hoveredSlug: string | null;
  onSelect: (slug: string) => void;
  onHover: (slug: string | null) => void;
}) {
  const activeSlug = hoveredSlug ?? selectedSlug ?? locations[0]?.slug ?? null;
  const previewLocation =
    locations.find((loc) => loc.slug === selectedSlug) ?? locations[0] ?? null;
  const previewHref = previewLocation
    ? buildDetailHref
      ? buildDetailHref(previewLocation.slug)
      : `/sauna/${previewLocation.slug}${effectiveDate ? `?date=${effectiveDate}` : ""}`
    : "";

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-[#efe9de]">
      {/* Subtle architectural map header */}
      <div className="flex items-center justify-between border-b border-border/70 bg-canvas/85 px-4 py-2.5 backdrop-blur-sm">
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">
          Kaart · Nederland
        </span>
        <span className="text-xs text-ink-muted">
          All-in prijzen per locatie
        </span>
      </div>

      {/* Interactive map canvas */}
      <div className="relative h-[460px] w-full select-none sm:h-[540px]">
        <svg
          viewBox="0 0 400 460"
          preserveAspectRatio="none"
          className="h-full w-full"
          role="img"
          aria-label="Kaart van Nederland met beschikbare privé sauna locaties"
        >
          {/* Subtle coordinate grid */}
          <g stroke="#d8cebe" strokeWidth="0.6" strokeOpacity="0.65">
            <line x1="80" y1="0" x2="80" y2="460" />
            <line x1="160" y1="0" x2="160" y2="460" />
            <line x1="240" y1="0" x2="240" y2="460" />
            <line x1="320" y1="0" x2="320" y2="460" />
            <line x1="0" y1="92" x2="400" y2="92" />
            <line x1="0" y1="184" x2="400" y2="184" />
            <line x1="0" y1="276" x2="400" y2="276" />
            <line x1="0" y1="368" x2="400" y2="368" />
          </g>

          {/* Netherlands landmass silhouette */}
          <path
            d="M174,46 L216,38 L272,46 L326,64 L344,106 L332,148 L344,196 L324,244 L298,278 L272,332 L262,388 L234,422 L214,398 L216,356 L168,342 L114,330 L76,306 L88,266 L104,228 L122,182 L134,132 L146,84 Z"
            fill="#faf8f4"
            stroke="#c9baa4"
            strokeWidth="1.5"
          />

          {/* IJsselmeer water tint */}
          <path
            d="M176,124 L218,116 L236,154 L222,192 L188,188 L174,158 Z"
            fill="#e5e9e4"
            stroke="#d0cabd"
            strokeWidth="1"
          />

          {/* Subtle reference city labels for orientation */}
          {REFERENCE_CITIES.map((city) => {
            const pos = projectNetherlandsPercent(city.lat, city.lng);
            const hasVenuePin = locations.some(
              (l) => l.city.toLowerCase() === city.name.toLowerCase(),
            );
            if (hasVenuePin) return null;
            return (
              <g
                key={city.name}
                transform={`translate(${(pos.leftPct / 100) * 400}, ${(pos.topPct / 100) * 460})`}
              >
                <circle r="2" fill="#b4a796" />
                <text
                  x="5"
                  y="3"
                  fontSize="9"
                  fill="#8c8376"
                  fontFamily="var(--ps-font-sans)"
                >
                  {city.name}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Accessible HTML button price pins */}
        {locations.map((loc) => {
          if (loc.latitude === null || loc.longitude === null) return null;
          const { leftPct, topPct } = projectNetherlandsPercent(loc.latitude, loc.longitude);
          const isActive = loc.slug === activeSlug;
          const isSelected = loc.slug === selectedSlug;

          return (
            <button
              key={loc.id}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${loc.name} in ${loc.city}, vanaf ${formatEuroCents(loc.minPriceCents)}`}
              onClick={() => onSelect(loc.slug)}
              onMouseEnter={() => onHover(loc.slug)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(loc.slug)}
              onBlur={() => onHover(null)}
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums shadow-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze ${
                isActive
                  ? "z-20 scale-110 border-charcoal bg-charcoal text-surface-elevated shadow-md"
                  : "z-10 border-border-strong bg-surface-elevated text-charcoal hover:border-charcoal"
              }`}
            >
              {formatEuroCents(loc.minPriceCents)}
            </button>
          );
        })}

        {/* Floating pinned venue preview bar anchored cleanly at the bottom */}
        {previewLocation ? (
          <div className="absolute inset-x-3 bottom-3 z-30 rounded-xl border border-border bg-canvas/95 p-3 shadow-soft backdrop-blur-md">
            <div className="flex items-center gap-3.5">
              <Link
                href={previewHref}
                className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-surface"
              >
                <VenueVisual
                  slug={previewLocation.slug}
                  label={previewLocation.name}
                  imageUrl={previewLocation.coverImageUrl}
                  className="h-full w-full"
                />
              </Link>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span className="truncate">
                    {previewLocation.city} · {previewLocation.suiteCount}{" "}
                    {previewLocation.suiteCount === 1 ? "suite" : "suites"}
                  </span>
                  {previewLocation.reviewCount > 0 ? (
                    <span className="shrink-0 font-medium text-charcoal">
                      <span className="text-bronze">★</span> {previewLocation.ratingAvg.toFixed(1)}
                    </span>
                  ) : null}
                </div>
                <Link
                  href={previewHref}
                  className="mt-0.5 block truncate font-serif text-base text-charcoal hover:text-bronze"
                >
                  {previewLocation.name}
                </Link>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-xs text-charcoal-soft">
                    <strong className="font-serif text-sm font-normal text-charcoal tabular-nums">
                      {formatEuroCents(previewLocation.minPriceCents)}
                    </strong>{" "}
                    <span className="text-[11px] text-ink-muted">
                      / {formatDurationLabel(previewLocation.minDurationMins)} all-in
                    </span>
                  </span>
                  <Link
                    href={previewHref}
                    className="shrink-0 text-xs font-medium text-bronze-ink transition-colors hover:text-charcoal"
                  >
                    Bekijk →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
