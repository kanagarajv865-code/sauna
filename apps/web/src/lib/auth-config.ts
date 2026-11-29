import type { AppEnv } from "@privesauna/shared";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function addOriginWithLoopbackAliases(
  target: Set<string>,
  rawUrl: string,
  includeLoopbackAliases: boolean,
): void {
  try {
    const parsed = new URL(rawUrl);
    target.add(parsed.origin);

    if (includeLoopbackAliases && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      const portSegment = parsed.port ? `:${parsed.port}` : "";
      target.add(`${parsed.protocol}//localhost${portSegment}`);
      target.add(`${parsed.protocol}//127.0.0.1${portSegment}`);
      target.add(`${parsed.protocol}//[::1]${portSegment}`);
    }
  } catch {
    // Ignore malformed URLs; env schema validates them upstream.
  }
}

function deriveRequestOrigin(request: Request): string | null {
  try {
    const url = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = forwardedHost || request.headers.get("host")?.trim();
    if (!host) {
      return url.origin;
    }
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const protocol = forwardedProto
      ? forwardedProto.endsWith(":")
        ? forwardedProto
        : `${forwardedProto}:`
      : url.protocol;
    return new URL(`${protocol}//${host}`).origin;
  } catch {
    return null;
  }
}

export function shouldUseSecureCookies(
  env: Pick<AppEnv, "NODE_ENV" | "DEMO_MODE" | "BETTER_AUTH_URL">,
): boolean {
  return (
    env.NODE_ENV === "production" &&
    !env.DEMO_MODE &&
    env.BETTER_AUTH_URL.startsWith("https://")
  );
}

export function buildTrustedOrigins(
  env: Pick<AppEnv, "NODE_ENV" | "DEMO_MODE" | "BETTER_AUTH_URL" | "NEXT_PUBLIC_APP_URL">,
  request?: Request,
): string[] {
  const origins = new Set<string>();
  const allowLocalOrigins = env.DEMO_MODE || env.NODE_ENV !== "production";

  addOriginWithLoopbackAliases(origins, env.BETTER_AUTH_URL, allowLocalOrigins);
  addOriginWithLoopbackAliases(origins, env.NEXT_PUBLIC_APP_URL, allowLocalOrigins);

  if (allowLocalOrigins && request) {
    const requestOrigin = deriveRequestOrigin(request);
    if (requestOrigin) {
      addOriginWithLoopbackAliases(origins, requestOrigin, true);
    }
  }

  return Array.from(origins);
}
