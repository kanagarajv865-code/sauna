import crypto from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { loadAuthPrincipalByUserId } from "@privesauna/db";
import {
  assertAdminAccess,
  parseEnv,
  toErrorEnvelope,
  type AuthPrincipal,
  type PlatformRole,
} from "@privesauna/shared";
import { auth } from "./auth";

export async function getServerAuthPrincipal(
  requestHeaders?: Headers,
): Promise<AuthPrincipal | null> {
  const hdrs = requestHeaders ?? (await headers());
  const session = await auth.api.getSession({ headers: hdrs });
  if (!session?.user?.id) {
    return null;
  }
  return loadAuthPrincipalByUserId(session.user.id);
}

/**
 * Enforces admin role boundaries and requires MFA for sensitive mutations in production.
 */
export function assertAdminRouteAccess(
  principal: AuthPrincipal | null | undefined,
  allowedRoles: readonly PlatformRole[],
  options?: { sensitive?: boolean },
): AuthPrincipal {
  const requireMfa = Boolean(options?.sensitive) && parseEnv().NODE_ENV === "production";
  return assertAdminAccess(principal, { allowedRoles, requireMfa });
}

export function verifySessionTokenHash(
  sessionToken: string | null | undefined,
  expectedHash: string | null | undefined,
): boolean {
  if (!sessionToken || !expectedHash) {
    return false;
  }
  const computed = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(expectedHash, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export async function runApiHandler<T>(
  handler: (context: { requestId: string }) => Promise<T>,
  status = 200,
): Promise<NextResponse> {
  const requestId = crypto.randomUUID();
  try {
    const data = await handler({ requestId });
    return NextResponse.json(data, {
      status,
      headers: { "x-request-id": requestId },
    });
  } catch (error) {
    const { statusCode, body } = toErrorEnvelope(error, requestId);
    const responseHeaders: Record<string, string> = { "x-request-id": requestId };
    if (
      body.error.code === "RATE_LIMITED" &&
      body.error.details &&
      typeof body.error.details.headers === "object" &&
      body.error.details.headers !== null
    ) {
      const { headers: rateHeaders, ...restDetails } = body.error.details;
      for (const [k, v] of Object.entries(rateHeaders as Record<string, unknown>)) {
        if (typeof v === "string") {
          responseHeaders[k] = v;
        }
      }
      body.error.details = restDetails;
    }
    return NextResponse.json(body, {
      status: statusCode,
      headers: responseHeaders,
    });
  }
}
