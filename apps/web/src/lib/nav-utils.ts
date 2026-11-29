import { routing, type AppLocale } from "../i18n/routing";

export interface LocaleOptionMeta {
  code: AppLocale;
  shortLabel: string;
  nativeName: string;
}

export const LOCALE_OPTIONS: readonly LocaleOptionMeta[] = [
  { code: "nl", shortLabel: "NL", nativeName: "Nederlands" },
  { code: "en", shortLabel: "EN", nativeName: "English" },
  { code: "de", shortLabel: "DE", nativeName: "Deutsch" },
] as const;

export const FOOTER_REGIONS: readonly { slug: string; label: string }[] = [
  { slug: "amsterdam", label: "Amsterdam" },
  { slug: "rotterdam", label: "Rotterdam" },
  { slug: "utrecht", label: "Utrecht" },
  { slug: "eindhoven", label: "Eindhoven" },
  { slug: "veluwe", label: "Veluwe" },
  { slug: "zuid-holland", label: "Zuid-Holland" },
] as const;

/**
 * Builds the pathname + preserved query string for locale switching so filters
 * (e.g., /zoeken?city=Utrecht&guests=2) survive language changes intact.
 */
export function buildLocalizedTarget(
  pathname: string,
  searchParams?: URLSearchParams | { toString(): string } | string | null,
): string {
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const rawQuery =
    typeof searchParams === "string"
      ? searchParams.replace(/^\?/, "")
      : searchParams
        ? searchParams.toString()
        : "";

  return rawQuery.length > 0 ? `${cleanPath}?${rawQuery}` : cleanPath;
}

/**
 * Determines whether a navigation link matches the current locale-free pathname.
 */
export function isNavItemActive(
  currentPathname: string,
  href: string,
  options?: { exact?: boolean },
): boolean {
  const normalizedCurrent =
    currentPathname.length > 1 ? currentPathname.replace(/\/+$/, "") : currentPathname;
  const normalizedHref = href.length > 1 ? href.replace(/\/+$/, "") : href;

  if (options?.exact || normalizedHref === "/") {
    return normalizedCurrent === normalizedHref;
  }

  return (
    normalizedCurrent === normalizedHref ||
    normalizedCurrent.startsWith(`${normalizedHref}/`)
  );
}

export interface HeaderAccessFlags {
  hasPartnerAccess: boolean;
  hasAdminAccess: boolean;
}

export interface WorkspaceNavLink {
  href: "/partner" | "/admin";
  label: string;
  tone: "partner" | "admin";
}

/**
 * Returns only the portal workspace links the current user is authorized to access.
 * Unauthenticated visitors and standard customers receive an empty list.
 */
export function getVisibleWorkspaceLinks(
  user: HeaderAccessFlags | null | undefined,
  labels: { partnerPortal: string; adminConsole: string },
): WorkspaceNavLink[] {
  if (!user) return [];
  const links: WorkspaceNavLink[] = [];
  if (user.hasPartnerAccess) {
    links.push({ href: "/partner", label: labels.partnerPortal, tone: "partner" });
  }
  if (user.hasAdminAccess) {
    links.push({ href: "/admin", label: labels.adminConsole, tone: "admin" });
  }
  return links;
}

/**
 * Deterministic state transitions for the mobile navigation drawer.
 */
export function nextMobileMenuOpenState(
  currentOpen: boolean,
  event: { type: "toggle" } | { type: "close" } | { type: "pathname_change" } | { type: "keydown"; key: string },
): boolean {
  switch (event.type) {
    case "toggle":
      return !currentOpen;
    case "close":
    case "pathname_change":
      return false;
    case "keydown":
      return event.key === "Escape" ? false : currentOpen;
  }
}

/**
 * Validates and normalizes an internal `?next=` redirect target for next-intl's
 * locale-aware `router.push()`. Rejects external/protocol-relative URLs and strips
 * any leading locale prefix (`/nl`, `/en`, `/de`) so `router.push()` never produces
 * a double-locale redirect such as `/en/en/account`.
 */
export function sanitizeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let path = raw.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) {
    return null;
  }

  let stripped = true;
  while (stripped) {
    stripped = false;
    for (const locale of routing.locales) {
      const prefix = `/${locale}`;
      if (path === prefix) {
        path = "/";
        stripped = true;
        break;
      }
      if (path.startsWith(`${prefix}/`)) {
        path = path.slice(prefix.length) || "/";
        stripped = true;
        break;
      }
      if (path.startsWith(`${prefix}?`) || path.startsWith(`${prefix}#`)) {
        path = `/${path.slice(prefix.length)}`;
        stripped = true;
        break;
      }
    }
  }

  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) {
    return null;
  }

  return path;
}
