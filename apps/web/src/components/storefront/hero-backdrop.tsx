import * as React from "react";

/**
 * Full-bleed architectural private-wellness backdrop for the EigenSauna landing hero.
 * Crafted in warm smoked cedar, honed travertine stone, soft dawn steam, and muted bronze
 * reflections — zero external stock hotlinks, SVG <pattern> slats, and zero heavy
 * software-rasterized feTurbulence/feGaussianBlur filters for instant LCP & smooth scrolling.
 */
export function HeroBackdrop() {
  return (
    <div
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
      >
        <defs>
          {/* Deep architectural charcoal-cedar base */}
          <linearGradient id="es-hero-wall" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#161310" />
            <stop offset="46%" stopColor="#241e18" />
            <stop offset="100%" stopColor="#181410" />
          </linearGradient>

          {/* Warm sunlit travertine niche glow */}
          <radialGradient id="es-hero-sanctuary-light" cx="76%" cy="38%" r="54%">
            <stop offset="0%" stopColor="#f3e7d4" stopOpacity="0.52" />
            <stop offset="32%" stopColor="#cca97e" stopOpacity="0.30" />
            <stop offset="68%" stopColor="#7a5b39" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#161310" stopOpacity="0" />
          </radialGradient>

          {/* Warm golden-hour rim light from upper right */}
          <radialGradient id="es-hero-amber-beam" cx="84%" cy="14%" r="44%">
            <stop offset="0%" stopColor="#f7ecda" stopOpacity="0.38" />
            <stop offset="48%" stopColor="#b99062" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#181410" stopOpacity="0" />
          </radialGradient>

          {/* Subtle sauna stove ember warmth at lower right inside alcove */}
          <radialGradient id="es-hero-hearth-glow" cx="75%" cy="67%" r="22%">
            <stop offset="0%" stopColor="#e8ba7f" stopOpacity="0.36" />
            <stop offset="55%" stopColor="#9a7448" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#181410" stopOpacity="0" />
          </radialGradient>

          {/* Travertine arch interior gradient */}
          <linearGradient id="es-hero-arch-stone" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="#eadcc6" stopOpacity="0.34" />
            <stop offset="52%" stopColor="#a7835a" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#261f18" stopOpacity="0.44" />
          </linearGradient>

          {/* Cedar wood slat shading */}
          <linearGradient id="es-hero-cedar-slat" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#dfc9ab" stopOpacity="0.15" />
            <stop offset="50%" stopColor="#8f6b43" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#100d0a" stopOpacity="0.30" />
          </linearGradient>

          {/* Reusable slat patterns replace 54 individual DOM rects */}
          <pattern
            id="es-hero-wall-slats"
            width="46"
            height="900"
            patternUnits="userSpaceOnUse"
          >
            <rect x="0" y="0" width="20" height="900" fill="url(#es-hero-cedar-slat)" />
          </pattern>

          <pattern
            id="es-hero-arch-slats"
            x="968"
            y="140"
            width="78"
            height="590"
            patternUnits="userSpaceOnUse"
          >
            <rect x="0" y="0" width="11" height="590" fill="#d8bfa0" fillOpacity="0.08" />
            <rect x="26" y="0" width="11" height="590" fill="#d8bfa0" fillOpacity="0.11" />
            <rect x="52" y="0" width="11" height="590" fill="#d8bfa0" fillOpacity="0.14" />
          </pattern>

          {/* Still stone soaking pool water surface */}
          <linearGradient id="es-hero-water" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#14110e" stopOpacity="0.90" />
            <stop offset="52%" stopColor="#241e18" stopOpacity="0.84" />
            <stop offset="76%" stopColor="#523f2c" stopOpacity="0.68" />
            <stop offset="100%" stopColor="#201a14" stopOpacity="0.88" />
          </linearGradient>

          {/* GPU-friendly radial steam plumes (replaces heavy Gaussian blur filter) */}
          <radialGradient id="es-hero-steam-primary" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5ebdc" stopOpacity="0.20" />
            <stop offset="48%" stopColor="#ead8be" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#f5ebdc" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="es-hero-steam-secondary" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e4cfa8" stopOpacity="0.16" />
            <stop offset="55%" stopColor="#d4b991" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#e4cfa8" stopOpacity="0" />
          </radialGradient>

          {/* Clip interior architectural cedar slats inside the sanctuary arch */}
          <clipPath id="es-hero-arch-clip">
            <path d="M 960 720 L 960 330 C 960 155 1420 155 1420 330 L 1420 720 Z" />
          </clipPath>
        </defs>

        {/* Base warm architectural wall */}
        <rect width="1600" height="900" fill="url(#es-hero-wall)" />

        {/* Subtle full-width smoked cedar wall slats */}
        <rect width="1600" height="900" fill="url(#es-hero-wall-slats)" opacity="0.55" />

        {/* Fine architectural shadow column framing the sanctuary */}
        <rect x="892" y="0" width="2" height="690" fill="#d9c4a6" fillOpacity="0.08" />

        {/* Architectural arched travertine spa alcove (right visual anchor) */}
        <path
          d="M 936 740 L 936 324 C 936 126 1444 126 1444 324 L 1444 740 Z"
          fill="#14110e"
          fillOpacity="0.52"
        />
        <path
          d="M 960 720 L 960 330 C 960 155 1420 155 1420 330 L 1420 720 Z"
          fill="url(#es-hero-arch-stone)"
          stroke="#e2cca9"
          strokeOpacity="0.24"
          strokeWidth="1.5"
        />
        {/* Inner stepped arch reveal line */}
        <path
          d="M 978 720 L 978 338 C 978 182 1402 182 1402 338 L 1402 720"
          fill="none"
          stroke="#f3e5cf"
          strokeOpacity="0.12"
          strokeWidth="1"
        />

        {/* Illuminated cedar sauna slats & floating benches inside the sanctuary arch */}
        <g clipPath="url(#es-hero-arch-clip)" opacity="0.58">
          <rect x="960" y="140" width="460" height="590" fill="url(#es-hero-arch-slats)" />
          {/* Backlit indirect warm LED cove strip along upper cedar backrest */}
          <rect x="976" y="454" width="428" height="3" fill="#f3dfc0" fillOpacity="0.32" />
          {/* Horizontal floating cedar sauna benches inside arch */}
          <rect x="960" y="514" width="460" height="17" fill="#2b221a" fillOpacity="0.76" />
          <rect x="960" y="514" width="460" height="2" fill="#eddcc2" fillOpacity="0.38" />
          <rect x="960" y="592" width="460" height="22" fill="#211a14" fillOpacity="0.84" />
          <rect x="960" y="592" width="460" height="2" fill="#dec39d" fillOpacity="0.30" />
        </g>

        {/* Warm daylight, golden-bronze radiance, and subtle hearth warmth */}
        <rect width="1600" height="900" fill="url(#es-hero-sanctuary-light)" />
        <rect width="1600" height="900" fill="url(#es-hero-amber-beam)" />
        <rect width="1600" height="900" fill="url(#es-hero-hearth-glow)" />

        {/* Delicate GPU-friendly volumetric steam plumes rising from the pool */}
        <g>
          <ellipse
            className="es-steam-primary"
            cx="1150"
            cy="480"
            rx="180"
            ry="260"
            fill="url(#es-hero-steam-primary)"
          />
          <ellipse
            className="es-steam-secondary"
            cx="1290"
            cy="360"
            rx="165"
            ry="240"
            fill="url(#es-hero-steam-secondary)"
          />
          <ellipse cx="1090" cy="610" rx="150" ry="130" fill="url(#es-hero-steam-primary)" />
        </g>

        {/* Calm architectural soaking pool horizon */}
        <rect x="0" y="690" width="1600" height="210" fill="url(#es-hero-water)" />
        <line
          x1="0"
          y1="690"
          x2="1600"
          y2="690"
          stroke="#dec6a4"
          strokeOpacity="0.26"
          strokeWidth="1"
        />

        {/* Soft bronze light reflections across the still water */}
        <g className="es-water-shimmer">
          <ellipse cx="1190" cy="734" rx="235" ry="12" fill="#cea775" fillOpacity="0.24" />
          <ellipse cx="1190" cy="772" rx="172" ry="8" fill="#ebd8bc" fillOpacity="0.19" />
          <ellipse cx="1195" cy="806" rx="118" ry="5" fill="#9a7448" fillOpacity="0.24" />
        </g>
      </svg>

      {/* Directional contrast scrim: keeps left editorial typography AAA-legible while revealing warm sanctuary right */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(102deg, rgba(20, 17, 14, 0.88) 0%, rgba(24, 20, 16, 0.68) 45%, rgba(24, 20, 16, 0.24) 100%)",
        }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            "linear-gradient(to top, rgba(18, 15, 12, 0.90) 0%, rgba(18, 15, 12, 0.36) 58%, transparent 100%)",
        }}
      />
    </div>
  );
}
