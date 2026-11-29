"use client";

import { useEffect, useState } from "react";
import { Button } from "@privesauna/ui";
import { Link, usePathname } from "@/i18n/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { isNavItemActive } from "@/lib/nav-utils";

export interface SiteHeaderUser {
  name: string;
  email: string;
  hasPartnerAccess: boolean;
  hasAdminAccess: boolean;
}

export interface SiteHeaderLabels {
  brandName: string;
  skipToContent: string;
  mainNavAria: string;
  openMenu: string;
  closeMenu: string;
  languageLabel: string;
  storefront: string;
  search: string;
  giftVoucher: string;
  howItWorks: string;
  becomePartner: string;
  account: string;
  signIn: string;
  partnerPortal: string;
  adminConsole: string;
  workspacesLabel: string;
}

export function SiteHeader({
  labels,
  user,
}: {
  labels: SiteHeaderLabels;
  user: SiteHeaderUser | null;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Auto-close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const primaryLinks = [
    { href: "/", label: labels.storefront, exact: true },
    { href: "/zoeken", label: labels.search, exact: false },
    { href: "/cadeaubon", label: labels.giftVoucher, exact: false },
    { href: "/hoe-werkt-het", label: labels.howItWorks, exact: false },
    { href: "/partner-worden", label: labels.becomePartner, exact: false },
  ] as const;

  const firstName = user?.name.trim().split(/\s+/)[0] || labels.account;
  const initials =
    user?.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "ES";

  return (
    <header className="ps-glass-header sticky top-0 z-40 border-b border-border/90">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-charcoal focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-canvas"
      >
        {labels.skipToContent}
      </a>

      <div className="mx-auto flex h-20 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
        >
          <BrandMark name={labels.brandName} />
        </Link>

        <nav
          aria-label={labels.mainNavAria}
          className="hidden items-center gap-1 lg:flex"
        >
          {primaryLinks.map((item) => {
            const active = isNavItemActive(pathname, item.href, {
              exact: item.exact,
            });
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "relative rounded-full bg-surface px-3.5 py-2 text-sm font-medium text-charcoal transition-colors"
                    : "rounded-full px-3.5 py-2 text-sm text-charcoal-soft transition-colors hover:bg-surface/60 hover:text-charcoal"
                }
              >
                {item.label}
                {active ? (
                  <span
                    className="absolute inset-x-4 bottom-0.5 h-0.5 rounded-full bg-bronze"
                    aria-hidden="true"
                  />
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 sm:gap-2.5">
          {user?.hasPartnerAccess ? (
            <Link
              href="/partner"
              className="hidden rounded-full border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-charcoal-soft transition-colors hover:border-border-strong hover:text-charcoal xl:inline-flex"
            >
              {labels.partnerPortal}
            </Link>
          ) : null}
          {user?.hasAdminAccess ? (
            <Link
              href="/admin"
              className="hidden rounded-full border border-bronze/40 bg-bronze-soft/70 px-3 py-1.5 text-xs font-medium text-bronze-ink transition-colors hover:bg-bronze-soft xl:inline-flex"
            >
              {labels.adminConsole}
            </Link>
          ) : null}

          <div className="hidden sm:block">
            <LocaleSwitcher ariaLabel={labels.languageLabel} />
          </div>

          <Button
            asChild
            variant={user ? "outline" : "charcoal"}
            size="sm"
            className="hidden sm:inline-flex"
          >
            <Link href={user ? "/account" : "/inloggen"} className="gap-2">
              {user ? (
                <>
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-bronze-soft text-[10px] font-semibold text-bronze-ink"
                    aria-hidden="true"
                  >
                    {initials}
                  </span>
                  <span>{firstName}</span>
                </>
              ) : (
                labels.signIn
              )}
            </Link>
          </Button>

          <Link
            href="/zoeken"
            className="inline-flex items-center rounded-full border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-charcoal lg:hidden"
          >
            {labels.search}
          </Link>

          <button
            type="button"
            aria-expanded={mobileOpen}
            aria-controls="storefront-mobile-nav"
            aria-label={mobileOpen ? labels.closeMenu : labels.openMenu}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface-elevated text-charcoal transition-colors hover:border-border-strong lg:hidden"
          >
            {mobileOpen ? (
              <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
                <path
                  d="M5 5l10 10M15 5L5 15"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
                <path
                  d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div
          id="storefront-mobile-nav"
          className="border-t border-border bg-canvas/98 shadow-lg lg:hidden"
        >
          <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6">
            <nav aria-label={labels.mainNavAria} className="grid gap-1">
              {primaryLinks.map((item) => {
                const active = isNavItemActive(pathname, item.href, {
                  exact: item.exact,
                });
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={
                      active
                        ? "flex items-center justify-between rounded-xl bg-surface px-4 py-3 text-sm font-medium text-charcoal"
                        : "flex items-center justify-between rounded-xl px-4 py-3 text-sm text-charcoal-soft transition-colors hover:bg-surface/60 hover:text-charcoal"
                    }
                  >
                    <span>{item.label}</span>
                    {active ? (
                      <span
                        className="h-2 w-2 rounded-full bg-bronze"
                        aria-hidden="true"
                      />
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <div className="rounded-2xl border border-border bg-surface/60 p-4">
              <div className="flex items-center justify-between gap-3">
                {user ? (
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-bronze-soft text-xs font-semibold text-bronze-ink">
                      {initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-charcoal">
                        {user.name}
                      </p>
                      <p className="truncate text-xs text-ink-muted">{user.email}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm font-medium text-charcoal">{labels.account}</p>
                )}
                <Button asChild variant={user ? "outline" : "charcoal"} size="sm">
                  <Link
                    href={user ? "/account" : "/inloggen"}
                    onClick={() => setMobileOpen(false)}
                  >
                    {user ? labels.account : labels.signIn}
                  </Link>
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="px-1 text-xs font-medium uppercase tracking-wider text-ink-muted">
                {labels.languageLabel}
              </p>
              <LocaleSwitcher variant="expanded" ariaLabel={labels.languageLabel} />
            </div>

            {user?.hasPartnerAccess || user?.hasAdminAccess ? (
              <div className="space-y-2 border-t border-border pt-4">
                <p className="px-1 text-xs font-medium uppercase tracking-wider text-ink-muted">
                  {labels.workspacesLabel}
                </p>
                <div className="flex flex-wrap gap-2">
                  {user.hasPartnerAccess ? (
                    <Link
                      href="/partner"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-lg border border-border bg-surface-elevated px-3.5 py-2 text-xs font-medium text-charcoal-soft hover:border-border-strong hover:text-charcoal"
                    >
                      {labels.partnerPortal}
                    </Link>
                  ) : null}
                  {user.hasAdminAccess ? (
                    <Link
                      href="/admin"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-lg border border-bronze/40 bg-bronze-soft/70 px-3.5 py-2 text-xs font-medium text-bronze-ink hover:bg-bronze-soft"
                    >
                      {labels.adminConsole}
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}
