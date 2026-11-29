import * as React from "react";

/**
 * Full-bleed architectural private-wellness backdrop for the EigenSauna landing hero.
 * Crafted in warm smoked cedar, travertine stone, soft dawn steam, and muted bronze
 * reflections — zero external stock hotlinks and instant LCP.
 */
export function HeroBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
      >
        <defs>
          {/* Deep architectural charcoal-cedar base */}
          <linearGradient id="es-hero-wall" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#191613" />
            <stop offset="48%" stopColor="#26211b" />
            <stop offset="100%" stopColor="#1b1713" />
          </linearGradient>

          {/* Warm sunlit travertine niche glow */}
          <radialGradient id="es-hero-sanctuary-light" cx="76%" cy="38%" r="52%">
            <stop offset="0%" stopColor="#efe4d2" stopOpacity="0.46" />
            <stop offset="34%" stopColor="#c7a57c" stopOpacity="0.28" />
            <stop offset="68%" stopColor="#7a5b39" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#191613" stopOpacity="0" />
          </radialGradient>

          {/* Warm golden-hour rim light from upper right */}
          <radialGradient id="es-hero-amber-beam" cx="84%" cy="14%" r="44%">
            <stop offset="0%" stopColor="#f5ead7" stopOpacity="0.34" />
            <stop offset="50%" stopColor="#b99062" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#1b1713" stopOpacity="0" />
          </radialGradient>

          {/* Travertine arch interior gradient */}
          <linearGradient id="es-hero-arch-stone" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#e5d7c1" stopOpacity="0.30" />
            <stop offset="55%" stopColor="#a7835a" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#2a231c" stopOpacity="0.38" />
          </linearGradient>

          {/* Cedar wood slat shading */}
          <linearGradient id="es-hero-cedar-slat" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#d9c3a5" stopOpacity="0.14" />
            <stop offset="50%" stopColor="#8f6b43" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#120f0c" stopOpacity="0.28" />
          </linearGradient>

          {/* Still stone soaking pool water surface */}
          <linearGradient id="es-hero-water" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#171411" stopOpacity="0.88" />
            <stop offset="52%" stopColor="#251f19" stopOpacity="0.82" />
            <stop offset="78%" stopColor="#4c3b2a" stopOpacity="0.64" />
            <stop offset="100%" stopColor="#231d17" stopOpacity="0.86" />
          </linearGradient>

          {/* Soft steam plume diffusion */}
          <filter id="es-hero-steam-blur" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="28" />
          </filter>

          {/* Ultra-subtle honed stone micro-grain */}
          <filter id="es-hero-grain">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.72"
              numOctaves="2"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>

          {/* Clip interior architectural cedar slats inside the sanctuary arch */}
          <clipPath id="es-hero-arch-clip">
            <path d="M 960 720 L 960 330 C 960 155 1420 155 1420 330 L 1420 720 Z" />
          </clipPath>
        </defs>

        {/* Base warm architectural wall */}
        <rect width="1600" height="900" fill="url(#es-hero-wall)" />

        {/* Subtle full-width smoked cedar wall slats */}
        <g opacity="0.55">
          {Array.from({ length: 36 }).map((_, idx) => (
            <rect
              key={`wall-slat-${idx}`}
              x={idx * 46}
              y={0}
              width={20}
              height={900}
              fill="url(#es-hero-cedar-slat)"
            />
          ))}
        </g>

        {/* Architectural arched travertine spa alcove (right visual anchor) */}
        <path
          d="M 936 740 L 936 324 C 936 126 1444 126 1444 324 L 1444 740 Z"
          fill="#15120f"
          fillOpacity="0.48"
        />
        <path
          d="M 960 720 L 960 330 C 960 155 1420 155 1420 330 L 1420 720 Z"
          fill="url(#es-hero-arch-stone)"
          stroke="#d9c4a6"
          strokeOpacity="0.2"
          strokeWidth="1.5"
        />

        {/* Illuminated cedar sauna slats inside the sanctuary arch */}
        <g clipPath="url(#es-hero-arch-clip)" opacity="0.5">
          {Array.from({ length: 18 }).map((_, idx) => (
            <rect
              key={`arch-slat-${idx}`}
              x={968 + idx * 26}
              y={140}
              width={11}
              height={590}
              fill="#d8bfa0"
              fillOpacity={0.08 + (idx % 3) * 0.03}
            />
          ))}
          {/* Horizontal floating cedar sauna benches inside arch */}
          <rect x="960" y="515" width="460" height="16" fill="#2c231b" fillOpacity="0.72" />
          <rect x="960" y="515" width="460" height="2" fill="#e8d8c0" fillOpacity="0.34" />
          <rect x="960" y="592" width="460" height="22" fill="#231c15" fillOpacity="0.82" />
          <rect x="960" y="592" width="460" height="2" fill="#d8be9b" fillOpacity="0.28" />
        </g>

        {/* Warm daylight & golden-bronze sanctuary radiance */}
        <rect width="1600" height="900" fill="url(#es-hero-sanctuary-light)" />
        <rect width="1600" height="900" fill="url(#es-hero-amber-beam)" />

        {/* Delicate volumetric steam ribbons rising from the pool */}
        <g filter="url(#es-hero-steam-blur)">
          <path
            d="M 1030 700 C 1070 570 1180 510 1165 375 C 1152 275 1245 215 1295 160"
            fill="none"
            stroke="#f5ebdc"
            strokeOpacity="0.18"
            strokeWidth="54"
            strokeLinecap="round"
          />
          <path
            d="M 1180 725 C 1225 605 1300 540 1285 410 C 1272 300 1365 245 1400 190"
            fill="none"
            stroke="#e4cfa8"
            strokeOpacity="0.14"
            strokeWidth="44"
            strokeLinecap="round"
          />
        </g>

        {/* Calm architectural soaking pool horizon */}
        <rect x="0" y="690" width="1600" height="210" fill="url(#es-hero-water)" />
        <line
          x1="0"
          y1="690"
          x2="1600"
          y2="690"
          stroke="#d6be9c"
          strokeOpacity="0.22"
          strokeWidth="1"
        />

        {/* Soft bronze light reflections across the still water */}
        <g opacity="0.42">
          <ellipse cx="1190" cy="738" rx="220" ry="12" fill="#c7a070" fillOpacity="0.22" />
          <ellipse cx="1190" cy="774" rx="165" ry="8" fill="#e6d3b7" fillOpacity="0.18" />
          <ellipse cx="1195" cy="808" rx="115" ry="5" fill="#9a7448" fillOpacity="0.22" />
        </g>

        {/* Subtle tactile stone grain */}
        <rect width="1600" height="900" filter="url(#es-hero-grain)" opacity="0.035" />
      </svg>

      {/* Directional contrast scrim: preserves bright sanctuary glow right while keeping left typography AAA-legible */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(100deg, rgba(22, 19, 16, 0.86) 0%, rgba(26, 22, 18, 0.66) 46%, rgba(26, 22, 18, 0.28) 100%)",
        }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            "linear-gradient(to top, rgba(20, 17, 14, 0.88) 0%, rgba(20, 17, 14, 0.35) 58%, transparent 100%)",
        }}
      />
    </div>
  );
}
