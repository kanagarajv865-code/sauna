import * as React from "react";
import { isSafeMediaImageUrl } from "@privesauna/shared";

const PALETTES = [
  { bg: "#ede4d6", wood: "#c7ad8d", accent: "#9a7448", shadow: "#3a3630" },
  { bg: "#e8e3da", wood: "#b8a892", accent: "#7c6548", shadow: "#2b2824" },
  { bg: "#efe8dc", wood: "#cfb89a", accent: "#8c6b43", shadow: "#332f2a" },
  { bg: "#e6e0d5", wood: "#bda78c", accent: "#4a6b57", shadow: "#272522" },
] as const;

function hashSlug(slug: string): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Quiet-luxury architectural spa artwork used when a venue has no uploaded photo yet.
 * Zero external stock dependencies and instant LCP.
 */
export function VenueVisual({
  slug,
  label,
  imageUrl,
  className = "h-48 w-full",
}: {
  slug: string;
  label: string;
  imageUrl?: string | null;
  className?: string;
}) {
  if (imageUrl && isSafeMediaImageUrl(imageUrl)) {
    return (
      <img
        src={imageUrl}
        alt={label}
        className={`${className} object-cover`}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    );
  }

  const palette = PALETTES[hashSlug(slug) % PALETTES.length]!;

  return (
    <div
      className={`${className} relative overflow-hidden`}
      style={{ backgroundColor: palette.bg }}
      role="img"
      aria-label={label}
    >
      <svg
        viewBox="0 0 600 360"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`glow-${slug}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#faf8f4" stopOpacity="0.65" />
            <stop offset="100%" stopColor={palette.wood} stopOpacity="0.4" />
          </linearGradient>
        </defs>
        <rect width="600" height="360" fill={`url(#glow-${slug})`} />
        {Array.from({ length: 14 }).map((_, idx) => (
          <rect
            key={idx}
            x={idx * 44 + 8}
            y={0}
            width={16}
            height={360}
            fill={palette.wood}
            fillOpacity="0.22"
          />
        ))}
        <path
          d="M170 360 L170 155 C170 85 430 85 430 155 L430 360 Z"
          fill={palette.shadow}
          fillOpacity="0.14"
        />
        <path
          d="M210 360 L210 175 C210 120 390 120 390 175 L390 360 Z"
          fill="#faf8f4"
          fillOpacity="0.72"
        />
        <ellipse cx="300" cy="312" rx="135" ry="26" fill={palette.accent} fillOpacity="0.25" />
        <ellipse cx="300" cy="316" rx="92" ry="15" fill={palette.accent} fillOpacity="0.32" />
      </svg>
    </div>
  );
}
