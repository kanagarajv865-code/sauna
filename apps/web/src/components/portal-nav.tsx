"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { isNavItemActive } from "@/lib/nav-utils";

export type PortalNavIcon =
  | "overview"
  | "suites"
  | "calendar"
  | "bookings"
  | "finance"
  | "team"
  | "onboarding";

export interface PortalNavItem {
  href: string;
  label: string;
  exact?: boolean;
  icon?: PortalNavIcon;
}

function NavIcon({ icon, active }: { icon: PortalNavIcon; active: boolean }) {
  const cls = `h-4 w-4 shrink-0 transition-opacity ${active ? "opacity-100" : "opacity-70 group-hover:opacity-100"}`;

  switch (icon) {
    case "overview":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case "suites":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <path
            d="M3.5 16.5V8.5L10 3.5l6.5 5v8a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M8 17v-4.5a2 2 0 1 1 4 0V17" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case "calendar":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <rect x="3" y="4.5" width="14" height="12.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3 8.5h14M6.5 2.5v3M13.5 2.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "bookings":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <path
            d="M4.5 5.5h11M4.5 10h11M4.5 14.5h7"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case "finance":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <rect x="2.5" y="4.5" width="15" height="11" rx="2" stroke="currentColor" strokeWidth="1.5" />
          <path d="M2.5 8.5h15M6 12.5h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "team":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <circle cx="8" cy="7" r="2.75" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M3.5 16c.6-2.4 2.4-3.75 4.5-3.75S11.9 13.6 12.5 16"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="14" cy="7.75" r="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M14.5 12.75c1.3.4 2.3 1.4 2.75 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "onboarding":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={cls} aria-hidden="true">
          <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 7v6M7 10h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function PortalNav({
  items,
  tone = "light",
  ariaLabel,
}: {
  items: readonly PortalNavItem[];
  tone?: "light" | "dark";
  ariaLabel: string;
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label={ariaLabel}
      className="flex gap-1.5 overflow-x-auto p-3 text-sm md:block md:space-y-1 md:p-4"
    >
      {items.map((item) => {
        const active = isNavItemActive(pathname, item.href, {
          exact: item.exact ?? false,
        });

        const classes =
          tone === "dark"
            ? active
              ? "group flex items-center gap-2.5 whitespace-nowrap rounded-xl bg-white/15 px-3.5 py-2.5 font-medium text-canvas shadow-sm transition-colors"
              : "group flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 font-medium text-canvas/75 transition-colors hover:bg-white/10 hover:text-canvas"
            : active
              ? "group relative flex items-center gap-2.5 whitespace-nowrap rounded-xl bg-charcoal px-3.5 py-2.5 font-medium text-canvas shadow-sm transition-colors"
              : "group flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 font-medium text-charcoal-soft transition-colors hover:bg-surface-elevated/90 hover:text-charcoal";

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={classes}
          >
            {item.icon ? <NavIcon icon={item.icon} active={active} /> : null}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
