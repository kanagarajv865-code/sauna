"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@privesauna/ui";
import { Link, usePathname } from "@/i18n/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { useFocusTrap } from "@/lib/a11y";
import {
  getVisibleWorkspaceLinks,
  isNavItemActive,
  nextMobileMenuOpenState,
} from "@/lib/nav-utils";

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
  mobileNavAria?: string;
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
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeDrawerButtonRef = useRef<HTMLButtonElement | null>(null);

  const closeMobileMenu = useCallback(() => {
    setMobileOpen((prev) => nextMobileMenuOpenState(prev, { type: "close" }));
  }, []);

  // Auto-close mobile drawer on route change
  useEffect(() => {
    setMobileOpen((prev) => nextMobileMenuOpenState(prev, { type: "pathname_change" }));
  }, [pathname]);

  // Lock background scroll while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  // Release drawer and focus trap when viewport expands to desktop (lg >= 1024px)
  useEffect(() => {
    if (!mobileOpen || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const desktopQuery = window.matchMedia("(min-width: 1024px)");
    if (desktopQuery.matches) {
      setMobileOpen((prev) => nextMobileMenuOpenState(prev, { type: "close" }));
      return;
    }
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setMobileOpen((prev) => nextMobileMenuOpenState(prev, { type: "close" }));
      }
    };
    desktopQuery.addEventListener("change", handleViewportChange);
    return () => desktopQuery.removeEventListener("change", handleViewportChange);
  }, [mobileOpen]);

  useFocusTrap({
    active: mobileOpen,
    containerRef: drawerRef,
    initialFocusRef: closeDrawerButtonRef,
    restoreFocusRef: menuButtonRef,
    onEscape: closeMobileMenu,
  });
  const primaryLinks = [
    { href: "/", label: labels.storefront, exact: true },
    { href: "/zoeken", label: labels.search, exact: false },
    { href: "/cadeaubon", label: labels.giftVoucher, exact: false },
    { href: "/hoe-werkt-het", label: labels.howItWorks, exact: false },
    { href: "/partner-worden", label: labels.becomePartner, exact: false },
  ] as const;

  const workspaceLinks = getVisibleWorkspaceLinks(user, {
    partnerPortal: labels.partnerPortal,
    adminConsole: labels.adminConsole,
  });

  const accountHref = user ? "/account" : "/inloggen";
  const accountActive = isNavItemActive(pathname, accountHref, { exact: false });
  const searchActive = isNavItemActive(pathname, "/zoeken", { exact: false });
  const mobileNavAria = labels.mobileNavAria ?? labels.mainNavAria;

  const firstName = user?.name.trim().split(/\s+/)[0] || labels.account;
  const initials =
    user?.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "ES";

  return (
    <>
      <header className="ps-glass-header safe-top sticky top-0 z-40 border-b border-border/90">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-charcoal focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-canvas focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-bronze focus:ring-offset-2 focus:ring-offset-canvas"
        >
          {labels.skipToContent}
        </a>

        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3.5 sm:h-20 sm:gap-4 sm:px-6">
          <Link
            href="/"
            aria-label={`${labels.brandName} — ${labels.storefront}`}
            className="inline-flex min-h-[44px] min-w-0 shrink items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            <span className="sm:hidden">
              <BrandMark name={labels.brandName} size="sm" />
            </span>
            <span className="hidden sm:inline-flex">
              <BrandMark name={labels.brandName} size="md" />
            </span>
          </Link>

          <nav
            aria-label={labels.mainNavAria}
            className="hidden min-w-0 items-center gap-0.5 lg:flex xl:gap-1"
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
                      ? "relative whitespace-nowrap rounded-full bg-surface px-2.5 py-2 text-[13px] font-medium text-charcoal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas xl:px-3.5 xl:text-sm"
                      : "whitespace-nowrap rounded-full px-2.5 py-2 text-[13px] text-charcoal-soft transition-colors hover:bg-surface/60 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas xl:px-3.5 xl:text-sm"
                  }
                >
                  {item.label}
                  {active ? (
                    <span
                      className="absolute inset-x-3 bottom-0.5 h-0.5 rounded-full bg-bronze xl:inset-x-4"
                      aria-hidden="true"
                    />
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {workspaceLinks.map((ws) => {
              const active = isNavItemActive(pathname, ws.href, { exact: false });
              return (
                <Link
                  key={ws.href}
                  href={ws.href}
                  aria-current={active ? "page" : undefined}
                  className={
                    ws.tone === "admin"
                      ? "hidden whitespace-nowrap rounded-full border border-bronze/40 bg-bronze-soft/70 px-3 py-1.5 text-xs font-medium text-bronze-ink transition-colors hover:bg-bronze-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas xl:inline-flex"
                      : "hidden whitespace-nowrap rounded-full border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-charcoal-soft transition-colors hover:border-border-strong hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas xl:inline-flex"
                  }
                >
                  {ws.label}
                </Link>
              );
            })}

            <div className="hidden sm:block">
              <LocaleSwitcher ariaLabel={labels.languageLabel} />
            </div>

            <Button
              asChild
              variant={user ? "outline" : "charcoal"}
              size="sm"
              className="hidden min-h-[44px] sm:inline-flex lg:min-h-[36px]"
            >
              <Link
                href={accountHref}
                aria-current={accountActive ? "page" : undefined}
                className="gap-2"
              >
                {user ? (
                  <>
                    <span
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-bronze-soft text-[10px] font-semibold text-bronze-ink"
                      aria-hidden="true"
                    >
                      {initials}
                    </span>
                    <span className="max-w-[96px] truncate">{firstName}</span>
                  </>
                ) : (
                  labels.signIn
                )}
              </Link>
            </Button>

            <Link
              href="/zoeken"
              aria-current={searchActive ? "page" : undefined}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-border-strong/80 bg-surface-elevated px-3.5 text-xs font-medium text-charcoal transition-colors hover:border-bronze focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas lg:hidden"
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                className="h-3.5 w-3.5 text-bronze"
                aria-hidden="true"
              >
                <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.7" />
                <path
                  d="m13.2 13.2 3.3 3.3"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
              <span>{labels.search}</span>
            </Link>

            <button
              ref={menuButtonRef}
              type="button"
              aria-expanded={mobileOpen}
              aria-controls="storefront-mobile-nav"
              aria-haspopup="dialog"
              aria-label={mobileOpen ? labels.closeMenu : labels.openMenu}
              onClick={() =>
                setMobileOpen((prev) => nextMobileMenuOpenState(prev, { type: "toggle" }))
              }
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border-strong/80 bg-surface-elevated text-charcoal transition-colors hover:border-bronze focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas lg:hidden"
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
      </header>

      {mobileOpen ? (
        <div
          id="storefront-mobile-nav"
          ref={drawerRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={mobileNavAria}
          className="fixed inset-0 z-50 flex justify-end outline-none focus:outline-none lg:hidden"
        >
          <div
            className="fixed inset-0 bg-charcoal/45 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={closeMobileMenu}
          />

          <div className="relative z-10 flex h-full w-full max-w-[360px] flex-col border-l border-border bg-canvas shadow-2xl">
            <div className="safe-top flex h-16 shrink-0 items-center justify-between border-b border-border px-4 sm:px-5">
              <Link
                href="/"
                onClick={closeMobileMenu}
                aria-label={`${labels.brandName} — ${labels.storefront}`}
                className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
              >
                <BrandMark name={labels.brandName} size="sm" />
              </Link>

              <button
                ref={closeDrawerButtonRef}
                type="button"
                aria-label={labels.closeMenu}
                onClick={closeMobileMenu}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border-strong/80 bg-surface-elevated text-charcoal transition-colors hover:border-bronze focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              >
                <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
                  <path
                    d="M5 5l10 10M15 5L5 15"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>

            <div className="safe-bottom-bar flex-1 space-y-5 overflow-y-auto px-4 pt-5 sm:px-5">
              <nav aria-label={mobileNavAria} className="grid gap-1.5">
                {primaryLinks.map((item) => {
                  const active = isNavItemActive(pathname, item.href, {
                    exact: item.exact,
                  });
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={closeMobileMenu}
                      className={
                        active
                          ? "flex min-h-[48px] items-center justify-between rounded-xl border border-bronze/35 bg-surface px-4 py-3 text-[15px] font-medium text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                          : "flex min-h-[48px] items-center justify-between rounded-xl px-4 py-3 text-[15px] text-charcoal-soft transition-colors hover:bg-surface/70 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                      }
                    >
                      <span>{item.label}</span>
                      {active ? (
                        <span
                          className="h-2 w-2 rounded-full bg-bronze"
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="text-xs text-ink-muted" aria-hidden="true">
                          →
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>

              <div className="rounded-2xl border border-border bg-surface/65 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {user ? (
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bronze-soft text-xs font-semibold text-bronze-ink"
                      >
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
                  <Button
                    asChild
                    variant={user ? "outline" : "charcoal"}
                    size="md"
                    className="min-h-[44px] shrink-0"
                  >
                    <Link
                      href={accountHref}
                      aria-current={accountActive ? "page" : undefined}
                      onClick={closeMobileMenu}
                    >
                      {user ? labels.account : labels.signIn}
                    </Link>
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="type-kicker px-1 text-[11px] text-ink-muted">
                  {labels.languageLabel}
                </p>
                <LocaleSwitcher variant="expanded" ariaLabel={labels.languageLabel} />
              </div>

              {workspaceLinks.length > 0 ? (
                <div className="space-y-2 border-t border-border pt-4">
                  <p className="type-kicker px-1 text-[11px] text-ink-muted">
                    {labels.workspacesLabel}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {workspaceLinks.map((ws) => {
                      const active = isNavItemActive(pathname, ws.href, { exact: false });
                      return (
                        <Link
                          key={ws.href}
                          href={ws.href}
                          aria-current={active ? "page" : undefined}
                          onClick={closeMobileMenu}
                          className={
                            ws.tone === "admin"
                              ? "flex min-h-[44px] items-center justify-center rounded-xl border border-bronze/40 bg-bronze-soft/70 px-3 text-center text-xs font-medium text-bronze-ink transition-colors hover:bg-bronze-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                              : "flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-surface-elevated px-3 text-center text-xs font-medium text-charcoal-soft transition-colors hover:border-border-strong hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                          }
                        >
                          {ws.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
