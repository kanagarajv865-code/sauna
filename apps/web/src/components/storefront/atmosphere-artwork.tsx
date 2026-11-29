import * as React from "react";

export type AtmosphereSlug =
  | "finse_sauna"
  | "jacuzzi"
  | "zwembad"
  | "overnachting"
  | "buiten";

/**
 * Curated architectural miniature illustrations for the "Ontdek op sfeer"
 * experience cards. Unified smoked cedar, travertine, basalt, and bronze palette.
 */
export function AtmosphereArtwork({
  slug,
  className = "h-36 w-full",
}: {
  slug: AtmosphereSlug;
  className?: string;
}) {
  return (
    <div className={`${className} relative overflow-hidden`} aria-hidden="true">
      <svg
        viewBox="0 0 360 220"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
      >
        {slug === "finse_sauna" ? (
          <>
            <defs>
              <linearGradient id="atm-cedar" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#261f18" />
                <stop offset="100%" stopColor="#463525" />
              </linearGradient>
              <radialGradient id="atm-cedar-glow" cx="72%" cy="62%" r="55%">
                <stop offset="0%" stopColor="#e8c89b" stopOpacity="0.52" />
                <stop offset="100%" stopColor="#261f18" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="360" height="220" fill="url(#atm-cedar)" />
            {Array.from({ length: 11 }).map((_, idx) => (
              <rect
                key={idx}
                x={0}
                y={idx * 20}
                width={360}
                height={9}
                fill="#c7a379"
                fillOpacity="0.14"
              />
            ))}
            <rect x="40" y="94" width="210" height="14" rx="2" fill="#1b1510" fillOpacity="0.78" />
            <rect x="40" y="94" width="210" height="2" fill="#ebd6b7" fillOpacity="0.48" />
            <rect x="24" y="140" width="236" height="18" rx="2" fill="#17120e" fillOpacity="0.86" />
            <rect x="24" y="140" width="236" height="2" fill="#d9b98f" fillOpacity="0.38" />
            <rect x="272" y="128" width="52" height="68" rx="6" fill="#1c1611" />
            <ellipse cx="298" cy="128" rx="24" ry="7" fill="#c9965c" fillOpacity="0.72" />
            <rect width="360" height="220" fill="url(#atm-cedar-glow)" />
          </>
        ) : slug === "jacuzzi" ? (
          <>
            <defs>
              <linearGradient id="atm-jacuzzi" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#201d19" />
                <stop offset="100%" stopColor="#352d24" />
              </linearGradient>
              <radialGradient id="atm-jacuzzi-glow" cx="50%" cy="72%" r="58%">
                <stop offset="0%" stopColor="#f0dec2" stopOpacity="0.44" />
                <stop offset="100%" stopColor="#201d19" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="360" height="220" fill="url(#atm-jacuzzi)" />
            <path
              d="M96 154 L96 86 C96 38 264 38 264 86 L264 154 Z"
              fill="#e4d2b8"
              fillOpacity="0.12"
              stroke="#e4d2b8"
              strokeOpacity="0.26"
              strokeWidth="1.2"
            />
            <rect x="0" y="148" width="360" height="72" fill="#181512" fillOpacity="0.88" />
            <ellipse
              cx="180"
              cy="170"
              rx="108"
              ry="24"
              fill="#9a7448"
              fillOpacity="0.28"
              stroke="#e5cfb0"
              strokeOpacity="0.35"
              strokeWidth="1.2"
            />
            <ellipse cx="180" cy="170" rx="66" ry="13" fill="#f3e6d1" fillOpacity="0.18" />
            <path
              d="M150 132 C154 108 168 98 164 74 M196 130 C200 104 214 96 208 68"
              fill="none"
              stroke="#f3e6d1"
              strokeOpacity="0.32"
              strokeWidth="8"
              strokeLinecap="round"
            />
            <rect width="360" height="220" fill="url(#atm-jacuzzi-glow)" />
          </>
        ) : slug === "zwembad" ? (
          <>
            <defs>
              <linearGradient id="atm-pool" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#1c211e" />
                <stop offset="100%" stopColor="#2d342f" />
              </linearGradient>
              <radialGradient id="atm-pool-light" cx="68%" cy="30%" r="58%">
                <stop offset="0%" stopColor="#e5efe9" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#1c211e" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="360" height="220" fill="url(#atm-pool)" />
            <rect x="52" y="0" width="26" height="146" fill="#ece5da" fillOpacity="0.14" />
            <rect x="166" y="0" width="26" height="146" fill="#ece5da" fillOpacity="0.12" />
            <rect x="280" y="0" width="26" height="146" fill="#ece5da" fillOpacity="0.16" />
            <rect x="0" y="138" width="360" height="82" fill="#151b18" fillOpacity="0.90" />
            <line
              x1="0"
              y1="138"
              x2="360"
              y2="138"
              stroke="#c9d8ce"
              strokeOpacity="0.34"
              strokeWidth="1.2"
            />
            <ellipse cx="220" cy="166" rx="108" ry="9" fill="#6f947c" fillOpacity="0.32" />
            <ellipse cx="220" cy="188" rx="68" ry="5" fill="#e5efe9" fillOpacity="0.22" />
            <rect width="360" height="220" fill="url(#atm-pool-light)" />
          </>
        ) : slug === "overnachting" ? (
          <>
            <defs>
              <linearGradient id="atm-stay" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#191614" />
                <stop offset="100%" stopColor="#2d251e" />
              </linearGradient>
              <radialGradient id="atm-stay-lamp" cx="64%" cy="46%" r="48%">
                <stop offset="0%" stopColor="#f5e3c6" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#191614" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="360" height="220" fill="url(#atm-stay)" />
            <circle cx="96" cy="64" r="24" fill="#f3e5cf" fillOpacity="0.14" />
            <circle cx="104" cy="60" r="21" fill="#1e1a16" />
            <rect x="44" y="146" width="272" height="44" rx="10" fill="#efe6d8" fillOpacity="0.16" />
            <rect x="58" y="134" width="84" height="18" rx="8" fill="#f5ede0" fillOpacity="0.34" />
            <rect x="150" y="134" width="84" height="18" rx="8" fill="#f5ede0" fillOpacity="0.28" />
            <rect x="266" y="88" width="38" height="58" rx="19" fill="#c79e6c" fillOpacity="0.45" />
            <circle cx="285" cy="112" r="10" fill="#f7ead6" fillOpacity="0.72" />
            <rect width="360" height="220" fill="url(#atm-stay-lamp)" />
          </>
        ) : (
          /* buiten */
          <>
            <defs>
              <linearGradient id="atm-outdoor" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#1f231d" />
                <stop offset="100%" stopColor="#353126" />
              </linearGradient>
              <radialGradient id="atm-outdoor-sun" cx="76%" cy="32%" r="54%">
                <stop offset="0%" stopColor="#f1dfc1" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#1f231d" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="360" height="220" fill="url(#atm-outdoor)" />
            <path
              d="M0 152 Q92 114 188 140 T360 128 L360 220 L0 220 Z"
              fill="#2c3329"
              fillOpacity="0.78"
            />
            <rect
              x="76"
              y="72"
              width="148"
              height="92"
              rx="4"
              fill="#191612"
              fillOpacity="0.86"
              stroke="#d9c2a2"
              strokeOpacity="0.35"
              strokeWidth="1.2"
            />
            <rect x="92" y="88" width="116" height="60" rx="2" fill="#cfa776" fillOpacity="0.26" />
            <rect x="108" y="130" width="84" height="8" fill="#1e1812" fillOpacity="0.72" />
            <rect x="0" y="164" width="360" height="56" fill="#171915" fillOpacity="0.90" />
            <ellipse cx="150" cy="186" rx="92" ry="8" fill="#cfa776" fillOpacity="0.24" />
            <rect width="360" height="220" fill="url(#atm-outdoor-sun)" />
          </>
        )}
      </svg>
    </div>
  );
}
