import { NextResponse, type NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import {
  buildContentSecurityPolicy,
  generateCspNonce,
  resolveSecurityHeaderOptionsFromEnv,
  shouldEnforceHttps,
  STRICT_TRANSPORT_SECURITY_VALUE,
} from "@privesauna/shared";
import { LOCALE_COOKIE_NAME, routing, type AppLocale } from "./i18n/routing";

const intlMiddleware = createMiddleware(routing);

const NON_PAGE_PATH_PATTERN = /^\/(?:api(?:\/|$)|_next(?:\/|$)|_vercel(?:\/|$))|\.[^/]+$/;
const LOCALE_PREFIX_PATTERN = /^\/(nl|en|de)(?:\/|$)/;

export default function middleware(request: NextRequest) {
  const securityOptions = resolveSecurityHeaderOptionsFromEnv(process.env);
  const enforceHttps = shouldEnforceHttps(securityOptions);

  if (NON_PAGE_PATH_PATTERN.test(request.nextUrl.pathname)) {
    const response = NextResponse.next();
    if (enforceHttps) {
      response.headers.set("Strict-Transport-Security", STRICT_TRANSPORT_SECURITY_VALUE);
    }
    return response;
  }

  const nonce = generateCspNonce();
  const csp = buildContentSecurityPolicy({
    ...securityOptions,
    nonce,
  });

  // Honor a returning visitor's explicit saved locale preference on unprefixed routes
  // (e.g. visiting "/" after switching to EN or DE via the language switcher).
  if (!LOCALE_PREFIX_PATTERN.test(request.nextUrl.pathname)) {
    const savedLocale = request.cookies.get(LOCALE_COOKIE_NAME)?.value as AppLocale | undefined;
    if (
      savedLocale &&
      savedLocale !== routing.defaultLocale &&
      routing.locales.includes(savedLocale)
    ) {
      const targetUrl = request.nextUrl.clone();
      targetUrl.pathname =
        request.nextUrl.pathname === "/"
          ? `/${savedLocale}`
          : `/${savedLocale}${request.nextUrl.pathname}`;
      const redirectResponse = NextResponse.redirect(targetUrl);
      redirectResponse.headers.set("Content-Security-Policy", csp);
      if (enforceHttps) {
        redirectResponse.headers.set(
          "Strict-Transport-Security",
          STRICT_TRANSPORT_SECURITY_VALUE,
        );
      }
      return redirectResponse;
    }
  }

  // Expose nonce & CSP on the forwarded request headers before next-intl clones
  // request.headers so Next.js automatically stamps `nonce="..."` onto all
  // server-rendered hydration and framework <script> tags.
  request.headers.set("x-nonce", nonce);
  request.headers.set("content-security-policy", csp);

  const response = intlMiddleware(request);
  response.headers.set("Content-Security-Policy", csp);
  if (enforceHttps) {
    response.headers.set("Strict-Transport-Security", STRICT_TRANSPORT_SECURITY_VALUE);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|_vercel).*)"],
};
