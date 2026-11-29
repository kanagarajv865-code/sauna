"use client";

import * as React from "react";
import { isSafeMediaImageUrl } from "@privesauna/shared";
import type { VenueVisualVariant } from "@/lib/suite-detail-helpers";
import { sanitizeImageUrl } from "@/lib/suite-detail";

const PALETTES = [
  { bg: "#ede4d6", stone: "#ded1be", wood: "#c4a784", accent: "#9a7448", water: "#5c7567", shadow: "#2d2924" },
  { bg: "#e9e3d9", stone: "#d8cec0", wood: "#b59d82", accent: "#826444", water: "#4a6b57", shadow: "#25221e" },
  { bg: "#efe8dc", stone: "#e1d5c4", wood: "#ccb293", accent: "#8e6b43", water: "#62786d", shadow: "#312d28" },
  { bg: "#e7e1d6", stone: "#d6ccbe", wood: "#b89f83", accent: "#4a6b57", water: "#557161", shadow: "#272522" },
] as const;

const DEFAULT_VARIANTS: readonly VenueVisualVariant[] = [
  "sanctuary",
  "timber",
  "thermal",
  "courtyard",
] as const;

function hashSlug(slug: string): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/**
 * Quiet-luxury architectural spa artwork used when a venue has no uploaded photo yet
 * or when an uploaded image fails to load. Warm travertine, vertical cedar slats,
 * calm water reflection, and whisper-quiet steam drift.
 * Uses React.useId() for collision-free SVG gradient IDs across repeated venue renders.
 */
export function VenueVisual({
  slug,
  label,
  imageUrl,
  variant,
  priority = false,
  sizes,
  className = "h-48 w-full",
}: {
  slug: string;
  label: string;
  imageUrl?: string | null;
  variant?: VenueVisualVariant;
  priority?: boolean;
  sizes?: string;
  className?: string;
}) {
  const reactId = React.useId();
  const sanitized = sanitizeImageUrl(imageUrl);
  const safeUrl = sanitized && isSafeMediaImageUrl(sanitized) ? sanitized : null;
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);

  if (safeUrl && failedUrl !== safeUrl) {
    return (
      <img
        src={safeUrl}
        alt={label}
        sizes={sizes}
        className={`${className} object-cover`}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={priority ? "high" : undefined}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(safeUrl)}
      />
    );
  }

  const hash = hashSlug(slug);
  const palette = PALETTES[hash % PALETTES.length]!;
  const resolvedVariant = variant ?? DEFAULT_VARIANTS[hash % DEFAULT_VARIANTS.length]!;
  const uid = sanitizeId(`${slug}-${resolvedVariant}-${reactId}`);

  return (
    <div
      className={`${className} relative overflow-hidden`}
      style={{ backgroundColor: palette.bg }}
      role="img"
      aria-label={label}
    >
      <svg
        viewBox="0 0 600 380"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`bg-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#faf8f4" stopOpacity="0.85" />
            <stop offset="55%" stopColor={palette.bg} stopOpacity="0.95" />
            <stop offset="100%" stopColor={palette.wood} stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id={`beam-${uid}`} x1="15%" y1="0%" x2="75%" y2="100%">
            <stop offset="0%" stopColor="#fffdf9" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#fffdf9" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`hearth-${uid}`} cx="50%" cy="62%" r="48%">
            <stop offset="0%" stopColor={palette.accent} stopOpacity="0.34" />
            <stop offset="100%" stopColor={palette.accent} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`pool-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={palette.water} stopOpacity="0.36" />
            <stop offset="100%" stopColor={palette.shadow} stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={`steam-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#fffdf9" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#fffdf9" stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect width="600" height="380" fill={`url(#bg-${uid})`} />

        {resolvedVariant === "timber" ? (
          <>
            {/* Horizontal Nordic cedar sauna slats + tiered benches + soft ember glow */}
            {Array.from({ length: 12 }).map((_, idx) => (
              <rect
                key={idx}
                x={0}
                y={idx * 24 + 10}
                width={600}
                height={14}
                fill={palette.wood}
                fillOpacity={0.14 + (idx % 3) * 0.04}
              />
            ))}
            <polygon points="80,0 260,0 410,380 180,380" fill={`url(#beam-${uid})`} />
            <rect x="44" y="236" width="512" height="22" rx="4" fill={palette.wood} fillOpacity="0.5" />
            <rect x="76" y="274" width="448" height="26" rx="4" fill={palette.wood} fillOpacity="0.68" />
            <rect x="44" y="318" width="512" height="62" fill={palette.shadow} fillOpacity="0.1" />
            <circle cx="468" cy="212" r="72" fill={`url(#hearth-${uid})`} />
            <rect x="440" y="186" width="56" height="90" rx="10" fill={palette.shadow} fillOpacity="0.26" />
            <ellipse cx="468" cy="186" rx="22" ry="7" fill={palette.accent} fillOpacity="0.48" />
          </>
        ) : resolvedVariant === "thermal" ? (
          <>
            {/* Stepped travertine plunge pool & calm concentric water ripples */}
            <rect x="0" y="0" width="600" height="226" fill={palette.stone} fillOpacity="0.34" />
            <path
              d="M90 226 L90 112 C90 48 510 48 510 112 L510 226 Z"
              fill="#faf8f4"
              fillOpacity="0.64"
            />
            <polygon points="150,0 320,0 470,226 240,226" fill={`url(#beam-${uid})`} />
            <rect x="0" y="226" width="600" height="154" fill={`url(#pool-${uid})`} />
            <rect x="0" y="224" width="600" height="5" fill="#faf8f4" fillOpacity="0.7" />
            <ellipse cx="300" cy="296" rx="190" ry="30" fill="none" stroke="#faf8f4" strokeOpacity="0.55" strokeWidth="1.5" />
            <ellipse cx="300" cy="296" rx="124" ry="18" fill="none" stroke="#faf8f4" strokeOpacity="0.45" strokeWidth="1.2" />
            <ellipse cx="300" cy="296" rx="64" ry="9" fill="#faf8f4" fillOpacity="0.24" />
          </>
        ) : resolvedVariant === "courtyard" ? (
          <>
            {/* Quiet architectural colonnade + botanical horizon silhouette */}
            {Array.from({ length: 5 }).map((_, idx) => (
              <rect
                key={idx}
                x={idx * 124 + 28}
                y={36}
                width={30}
                height={308}
                rx="2"
                fill={palette.shadow}
                fillOpacity="0.1"
              />
            ))}
            <rect x="0" y="0" width="600" height="44" fill={palette.stone} fillOpacity="0.5" />
            <rect x="0" y="330" width="600" height="50" fill={palette.wood} fillOpacity="0.35" />
            <circle cx="430" cy="148" r="64" fill="#faf8f4" fillOpacity="0.68" />
            <path
              d="M0 294 Q150 250 300 282 T600 272 L600 330 L0 330 Z"
              fill={palette.water}
              fillOpacity="0.22"
            />
            <polygon points="340,44 520,44 430,330 220,330" fill={`url(#beam-${uid})`} />
          </>
        ) : (
          <>
            {/* Sanctuary hero: vertical timber louvers + sculpted limestone arch + glowing basin */}
            {Array.from({ length: 15 }).map((_, idx) => (
              <rect
                key={idx}
                x={idx * 42 + 6}
                y={0}
                width={14}
                height={380}
                fill={palette.wood}
                fillOpacity="0.18"
              />
            ))}
            <path
              d="M148 380 L148 152 C148 64 452 64 452 152 L452 380 Z"
              fill={palette.shadow}
              fillOpacity="0.14"
            />
            <path
              d="M188 380 L188 172 C188 102 412 102 412 172 L412 380 Z"
              fill="#faf8f4"
              fillOpacity="0.78"
            />
            <polygon points="190,40 370,40 480,380 230,380" fill={`url(#beam-${uid})`} />
            <circle cx="300" cy="240" r="100" fill={`url(#hearth-${uid})`} />
            <path
              d="M262 292 C248 258 278 232 266 196 C258 176 270 158 278 144"
              fill="none"
              stroke={`url(#steam-${uid})`}
              strokeWidth="12"
              strokeLinecap="round"
              className="ps-steam-drift"
            />
            <path
              d="M332 296 C346 264 316 238 330 202 C338 182 326 164 318 150"
              fill="none"
              stroke={`url(#steam-${uid})`}
              strokeWidth="10"
              strokeLinecap="round"
              className="ps-steam-drift-delayed"
            />
            <ellipse cx="300" cy="322" rx="156" ry="28" fill={`url(#pool-${uid})`} />
            <ellipse cx="300" cy="322" rx="112" ry="18" fill="none" stroke="#faf8f4" strokeOpacity="0.55" strokeWidth="1.2" />
            <ellipse cx="300" cy="326" rx="76" ry="11" fill={palette.accent} fillOpacity="0.28" />
          </>
        )}
      </svg>
    </div>
  );
}
