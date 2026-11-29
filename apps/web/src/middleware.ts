import { NextResponse, type NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import {
  buildContentSecurityPolicy,
  generateCspNonce,
  resolveSecurityHeaderOptionsFromEnv,
  shouldEnforceHttps,
  STRICT_TRANSPORT_SECURITY_VALUE,
} from "@privesauna/shared";
import { routing } from "./i18n/routing";

const intlMiddleware = createMiddleware(routing);

const NON_PAGE_PATH_PATTERN = /^\/(?:api(?:\/|$)|_next(?:\/|$)|_vercel(?:\/|$))|\.[^/]+$/;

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
