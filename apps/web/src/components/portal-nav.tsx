"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { isNavItemActive } from "@/lib/nav-utils";

export interface PortalNavItem {
  href: string;
  label: string;
  exact?: boolean;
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
      className="flex gap-1 overflow-x-auto p-3 text-sm md:block md:space-y-1 md:p-4"
    >
      {items.map((item) => {
        const active = isNavItemActive(pathname, item.href, {
          exact: item.exact ?? false,
        });

        const classes =
          tone === "dark"
            ? active
              ? "whitespace-nowrap rounded-lg bg-white/15 px-3.5 py-2.5 font-medium text-canvas shadow-sm md:block"
              : "whitespace-nowrap rounded-lg px-3.5 py-2.5 font-medium text-canvas/75 transition-colors hover:bg-white/10 hover:text-canvas md:block"
            : active
              ? "whitespace-nowrap rounded-lg bg-charcoal px-3.5 py-2.5 font-medium text-canvas shadow-sm md:block"
              : "whitespace-nowrap rounded-lg px-3.5 py-2.5 font-medium text-charcoal-soft transition-colors hover:bg-surface-elevated hover:text-charcoal md:block";

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={classes}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
