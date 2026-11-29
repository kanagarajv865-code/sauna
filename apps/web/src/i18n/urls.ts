import { routing, type AppLocale } from "./routing";

export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

export const LOCALE_DISPLAY_NAMES: Record<AppLocale, string> = {
  nl: "Nederlands",
  en: "English",
  de: "Deutsch",
};

export function isAppLocale(value: string | null | undefined): value is AppLocale {
  if (!value) return false;
  return (routing.locales as readonly string[]).includes(value);
}

export function resolveAppLocale(value: string | null | undefined): AppLocale {
  if (value && isAppLocale(value.trim().toLowerCase())) {
    return value.trim().toLowerCase() as AppLocale;
  }
  return routing.defaultLocale;
}

/**
 * Strips any leading locale prefix (e.g. `/nl`, `/en`, `/de`) from a path so
 * callers can re-apply canonical `as-needed` prefixing without double-prefixing.
 */
export function stripLocalePrefix(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === "/") return "/";
  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;

  for (const loc of routing.locales) {
    if (withLeadingSlash === `/${loc}`) return "/";
    if (withLeadingSlash.startsWith(`/${loc}/`)) {
      return withLeadingSlash.slice(loc.length + 1) || "/";
    }
    if (withLeadingSlash.startsWith(`/${loc}?`) || withLeadingSlash.startsWith(`/${loc}#`)) {
      return `/${withLeadingSlash.slice(loc.length + 1)}`;
    }
  }
  return withLeadingSlash;
}

/**
 * Formats an internal pathname for the given locale consistent with
 * `routing.localePrefix = "as-needed"` and `routing.defaultLocale = "nl"`:
 *   - nl + "/"       -> "/"
 *   - nl + "/zoeken" -> "/zoeken"
 *   - en + "/"       -> "/en"
 *   - en + "/zoeken" -> "/en/zoeken"
 *   - de + "/zoeken" -> "/de/zoeken"
 */
export function buildLocalizedPath(
  locale: string | null | undefined,
  pathname = "/",
): string {
  const resolved = resolveAppLocale(locale);
  const cleanPath = stripLocalePrefix(pathname);

  if (resolved === routing.defaultLocale && routing.localePrefix === "as-needed") {
    return cleanPath;
  }

  if (cleanPath === "/") {
    return `/${resolved}`;
  }
  if (cleanPath.startsWith("/?") || cleanPath.startsWith("/#")) {
    return `/${resolved}${cleanPath.slice(1)}`;
  }
  return `/${resolved}${cleanPath}`;
}

/**
 * Builds an absolute canonical URL for the given locale and internal pathname.
 */
export function buildLocalizedUrl(
  baseUrl: string,
  locale: string | null | undefined,
  pathname = "/",
): string {
  const origin = baseUrl.replace(/\/+$/, "");
  const localizedPath = buildLocalizedPath(locale, pathname);
  return `${origin}${localizedPath}`;
}

/**
 * Builds the `alternates.languages` map (including `x-default`) matching
 * next-intl middleware's `Link` header under `localePrefix: "as-needed"`.
 */
export function buildLocaleAlternates(
  baseUrl: string,
  pathname = "/",
): Record<AppLocale | "x-default", string> {
  return {
    nl: buildLocalizedUrl(baseUrl, "nl", pathname),
    en: buildLocalizedUrl(baseUrl, "en", pathname),
    de: buildLocalizedUrl(baseUrl, "de", pathname),
    "x-default": buildLocalizedUrl(baseUrl, routing.defaultLocale, pathname),
  };
}

/**
 * Constructs an internal href for `useRouter().replace(href, { locale })` that
 * preserves the current query string and URL hash fragment across locale switches.
 */
export function buildLocaleSwitchHref(
  pathname: string,
  search = "",
  hash = "",
): string {
  const cleanPath = stripLocalePrefix(pathname || "/");
  const normalizedSearch =
    search && search !== "?" ? (search.startsWith("?") ? search : `?${search}`) : "";
  const normalizedHash =
    hash && hash !== "#" ? (hash.startsWith("#") ? hash : `#${hash}`) : "";

  return `${cleanPath}${normalizedSearch}${normalizedHash}`;
}

/**
 * Extracts a valid `AppLocale` from a raw HTTP `Cookie` header (`NEXT_LOCALE=...`).
 */
export function parseLocaleCookieHeader(
  cookieHeader: string | null | undefined,
): AppLocale | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rawValueParts] = part.trim().split("=");
    if (rawKey === LOCALE_COOKIE_NAME) {
      try {
        const value = decodeURIComponent(rawValueParts.join("=").trim());
        return isAppLocale(value) ? value : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}
