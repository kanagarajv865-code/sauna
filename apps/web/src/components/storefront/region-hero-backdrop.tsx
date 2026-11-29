import * as React from "react";

const TONE_ACCENTS = [
  { glow: "#e6d2b5", beam: "#b48a5b", arch: "#d9c2a1" },
  { glow: "#dfd4c3", beam: "#9c7b56", arch: "#c9b89e" },
  { glow: "#e7d8c2", beam: "#a98258", arch: "#d6c3a8" },
  { glow: "#d8ddd4", beam: "#869887", arch: "#c7cfc4" },
] as const;

function hashSlug(slug: string): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Architectural quiet-luxury backdrop for `/regio/[slug]` mastheads.
 * Mirrors the smoked cedar, travertine arch, and muted bronze reflections of
 * the EigenSauna landing hero with zero external stock hotlinks and instant LCP.
 */
export function RegionHeroBackdrop({ slug }: { slug: string }) {
  const accent = TONE_ACCENTS[hashSlug(slug) % TONE_ACCENTS.length]!;
  const safeId = slug.replace(/[^a-z0-9-]/gi, "");

  return (
    <div
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1600 640"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
      >
        <defs>
          <linearGradient id={`reg-wall-${safeId}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#191613" />
            <stop offset="55%" stopColor="#241f19" />
            <stop offset="100%" stopColor="#171411" />
          </linearGradient>

          <radialGradient id={`reg-glow-${safeId}`} cx="82%" cy="32%" r="54%">
            <stop offset="0%" stopColor={accent.glow} stopOpacity="0.34" />
            <stop offset="42%" stopColor={accent.beam} stopOpacity="0.16" />
            <stop offset="100%" stopColor="#191613" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={`reg-slat-${safeId}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#d9c3a5" stopOpacity="0.11" />
            <stop offset="55%" stopColor="#8f6b43" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#120f0c" stopOpacity="0.24" />
          </linearGradient>

          <linearGradient id={`reg-arch-${safeId}`} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor={accent.arch} stopOpacity="0.22" />
            <stop offset="65%" stopColor={accent.beam} stopOpacity="0.1" />
            <stop offset="100%" stopColor="#191613" stopOpacity="0.32" />
          </linearGradient>
        </defs>

        <rect width="1600" height="640" fill={`url(#reg-wall-${safeId})`} />

        {/* Subtle vertical cedar battens */}
        <g opacity="0.45">
          {Array.from({ length: 34 }).map((_, idx) => (
            <rect
              key={`reg-slat-${idx}`}
              x={idx * 48}
              y={0}
              width={18}
              height={640}
              fill={`url(#reg-slat-${safeId})`}
            />
          ))}
        </g>

        {/* Quiet architectural double-arch niche on the right */}
        <path
          d="M 1030 640 L 1030 230 C 1030 92 1460 92 1460 230 L 1460 640 Z"
          fill="#14110e"
          fillOpacity="0.45"
        />
        <path
          d="M 1054 640 L 1054 240 C 1054 120 1436 120 1436 240 L 1436 640 Z"
          fill={`url(#reg-arch-${safeId})`}
          stroke={accent.arch}
          strokeOpacity="0.18"
          strokeWidth="1.25"
        />
        <path
          d="M 1110 640 L 1110 272 C 1110 184 1380 184 1380 272 L 1380 640 Z"
          fill="none"
          stroke="#f0e3cf"
          strokeOpacity="0.12"
          strokeWidth="1"
        />

        {/* Warm architectural daylight glow */}
        <rect width="1600" height="640" fill={`url(#reg-glow-${safeId})`} />
      </svg>

      {/* Directional contrast scrim for crisp AAA readability on editorial headlines */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(96deg, rgba(22, 19, 16, 0.90) 0%, rgba(25, 22, 18, 0.72) 54%, rgba(25, 22, 18, 0.34) 100%)",
        }}
      />
    </div>
  );
}
