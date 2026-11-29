import * as React from "react";
import { isSafeMediaImageUrl } from "@privesauna/shared";

const PALETTES = [
  { bg: "#ede4d6", wood: "#c4a886", accent: "#9a7448", shadow: "#3a3630", water: "#856744" },
  { bg: "#e8e3da", wood: "#b6a58d", accent: "#7c6548", shadow: "#2b2824", water: "#6f5d47" },
  { bg: "#efe8dc", wood: "#cbb394", accent: "#8c6b43", shadow: "#332f2a", water: "#7e6342" },
  { bg: "#e6e0d5", wood: "#bba488", accent: "#446652", shadow: "#272522", water: "#4f6d5b" },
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
 * Warm travertine, vertical cedar slats, calm water reflection, and whisper-quiet steam drift.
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
  const safeId = slug.replace(/[^a-zA-Z0-9_-]/g, "");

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
          <linearGradient id={`glow-${safeId}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fffdf9" stopOpacity="0.72" />
            <stop offset="55%" stopColor={palette.bg} stopOpacity="0.2" />
            <stop offset="100%" stopColor={palette.wood} stopOpacity="0.46" />
          </linearGradient>
          <radialGradient id={`sun-${safeId}`} cx="50%" cy="22%" r="55%">
            <stop offset="0%" stopColor="#fffdf9" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#fffdf9" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`steam-${safeId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#fffdf9" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#fffdf9" stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect width="600" height="360" fill={`url(#glow-${safeId})`} />

        {/* Architectural cedar wall slats */}
        {Array.from({ length: 15 }).map((_, idx) => (
          <rect
            key={idx}
            x={idx * 42 + 6}
            y={0}
            width={14}
            height={360}
            fill={palette.wood}
            fillOpacity={idx % 2 === 0 ? "0.24" : "0.14"}
          />
        ))}

        {/* Warm daylight arch reveal */}
        <path
          d="M168 360 L168 152 C168 80 432 80 432 152 L432 360 Z"
          fill={palette.shadow}
          fillOpacity="0.14"
        />
        <path
          d="M206 360 L206 172 C206 116 394 116 394 172 L394 360 Z"
          fill="#fffdf9"
          fillOpacity="0.76"
        />
        <ellipse cx="300" cy="145" rx="110" ry="72" fill={`url(#sun-${safeId})`} />

        {/* Whisper-quiet rising thermal steam wisps */}
        <path
          d="M262 292 C248 258 278 232 266 196 C258 176 270 158 278 144"
          fill="none"
          stroke={`url(#steam-${safeId})`}
          strokeWidth="12"
          strokeLinecap="round"
          className="ps-steam-drift"
        />
        <path
          d="M332 296 C346 264 316 238 330 202 C338 182 326 164 318 150"
          fill="none"
          stroke={`url(#steam-${safeId})`}
          strokeWidth="10"
          strokeLinecap="round"
          className="ps-steam-drift-delayed"
        />

        {/* Calm thermal basin reflection */}
        <ellipse cx="300" cy="312" rx="142" ry="26" fill={palette.water} fillOpacity="0.22" />
        <ellipse cx="300" cy="316" rx="94" ry="14" fill={palette.accent} fillOpacity="0.32" />
        <line
          x1="234"
          y1="316"
          x2="366"
          y2="316"
          stroke="#fffdf9"
          strokeOpacity="0.55"
          strokeWidth="1.25"
        />
      </svg>
    </div>
  );
}
