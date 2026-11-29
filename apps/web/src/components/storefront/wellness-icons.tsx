import * as React from "react";

interface IconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
}

const baseProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const,
};

export const FACILITY_DESCRIPTIONS: Record<string, string> = {
  finse_sauna: "Droge cederhout-warmte tussen 80 en 95 °C",
  jacuzzi: "Verwarmd bubbelbad exclusief voor jouw sessie",
  zwembad: "Besloten binnenzwembad op aangename temperatuur",
  infrarood: "Diepe, milde stralingswarmte voor spierherstel",
  stoombad: "Aromatische stoomcabine met hoge luchtvochtigheid",
  buiten: "Beschutte buitenruimte of tuin om af te koelen",
  overnachting: "Mogelijkheid om jouw wellness-sessie te verlengen",
  massage: "Ontspanningsrituelen en optionele massage-extra's",
  romantisch: "Sfeervolle verlichting en intieme inrichting voor twee",
  luxe: "Hoogwaardige materialen, regendouches en ruime lounge",
};

export function FacilityIcon({ slug, className = "h-5 w-5" }: { slug: string; className?: string }) {
  switch (slug) {
    case "finse_sauna":
      return (
        <svg {...baseProps} className={className}>
          <path d="M4 18h16" />
          <path d="M6 14h12" />
          <path d="M8 10c0-1.5 1-2.5 1-4" />
          <path d="M12 10c0-1.5 1-2.5 1-4" />
          <path d="M16 10c0-1.5 1-2.5 1-4" />
          <path d="M5 18v2M19 18v2" />
        </svg>
      );
    case "jacuzzi":
      return (
        <svg {...baseProps} className={className}>
          <path d="M3 13h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5v-2Z" />
          <circle cx="8.5" cy="9.5" r="1" />
          <circle cx="12" cy="7.5" r="1.25" />
          <circle cx="15.5" cy="9.5" r="1" />
        </svg>
      );
    case "zwembad":
      return (
        <svg {...baseProps} className={className}>
          <path d="M2 16c1.5-1.2 3-1.2 4.5 0s3 1.2 4.5 0 3-1.2 4.5 0 3 1.2 4.5 0" />
          <path d="M2 20c1.5-1.2 3-1.2 4.5 0s3 1.2 4.5 0 3-1.2 4.5 0 3 1.2 4.5 0" />
          <path d="M8 12V6a2 2 0 0 1 2-2h0a2 2 0 0 1 2 2v1" />
          <path d="M15 12V6a2 2 0 0 1 2-2h0a2 2 0 0 1 2 2v1" />
          <path d="M8 9h7" />
        </svg>
      );
    case "infrarood":
      return (
        <svg {...baseProps} className={className}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12" />
        </svg>
      );
    case "stoombad":
      return (
        <svg {...baseProps} className={className}>
          <path d="M6 19h12" />
          <path d="M8 15c-1-1.5 1-3 0-4.5S9 7.5 8 6" />
          <path d="M12 15c-1-1.5 1-3 0-4.5S13 7.5 12 6" />
          <path d="M16 15c-1-1.5 1-3 0-4.5S17 7.5 16 6" />
        </svg>
      );
    case "buiten":
      return (
        <svg {...baseProps} className={className}>
          <path d="M12 21V9" />
          <path d="M12 9c0-4 3-6 7-6 0 4-2 7-7 6Z" />
          <path d="M12 13c0-3.5-2.8-5.5-6.5-5.5 0 3.8 1.8 6.2 6.5 5.5Z" />
        </svg>
      );
    case "overnachting":
      return (
        <svg {...baseProps} className={className}>
          <path d="M20 14.5A7.5 7.5 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5Z" />
        </svg>
      );
    case "massage":
      return (
        <svg {...baseProps} className={className}>
          <path d="M12 4c2.8 2.4 4.5 5.4 4.5 8.5a4.5 4.5 0 1 1-9 0C7.5 9.4 9.2 6.4 12 4Z" />
          <path d="M12 14v5" />
        </svg>
      );
    case "romantisch":
      return (
        <svg {...baseProps} className={className}>
          <path d="M12 20s-7-4.4-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10c0 5.6-7 10-7 10Z" />
        </svg>
      );
    case "luxe":
    default:
      return (
        <svg {...baseProps} className={className}>
          <path d="M12 3l2.2 5.4L20 10.5l-5.8 2.1L12 18l-2.2-5.4L4 10.5l5.8-2.1L12 3Z" />
        </svg>
      );
  }
}

export function PrivacyLockIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function CleaningSparkleIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
    </svg>
  );
}

export function LiveCalendarIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
      <path d="m9.5 15 1.8 1.8 3.4-3.6" />
    </svg>
  );
}

export function TransparentPriceIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.5 9.2a3.3 3.3 0 0 0-5.4 1.3M9.1 13.5a3.3 3.3 0 0 0 5.4 1.3M8 11h5M8 13h4.5" />
    </svg>
  );
}

export function MapPinIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}

export function UsersIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 19a6 6 0 0 1 12 0" />
      <circle cx="16.5" cy="9" r="2.2" />
      <path d="M16.5 14a4.5 4.5 0 0 1 4.5 4.5" />
    </svg>
  );
}

export function ClockIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ShieldCheckIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <svg {...baseProps} className={className}>
      <path d="M12 3l7 3v5c0 4.6-3 8.5-7 10-4-1.5-7-5.4-7-10V6l7-3Z" />
      <path d="m9.2 12.2 2 2 3.8-4" />
    </svg>
  );
}

export function StarFilledIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4 6.2 20.5l1.1-6.5-4.7-4.6 6.5-.9L12 2.6Z" />
    </svg>
  );
}
