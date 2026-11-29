import crypto from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { loadAuthPrincipalByUserId } from "@privesauna/db";
import {
  ADMIN_MODERATION_ROLES,
  ApiError,
  assertAdminAccess,
  canAccessPartnerOrg,
  hasAdminPermission,
  isAdminMfaRequired,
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
 * Enforces admin role boundaries and requires MFA for sensitive mutations in
 * production by default, with `REQUIRE_ADMIN_MFA=true` as an additional opt-in.
 */
export function assertAdminRouteAccess(
  principal: AuthPrincipal | null | undefined,
  allowedRoles: readonly PlatformRole[],
  options?: { sensitive?: boolean },
): AuthPrincipal {
  const env = parseEnv();
  const requireMfa =
    Boolean(options?.sensitive) &&
    (env.NODE_ENV === "production" || isAdminMfaRequired(env));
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

export function hashSessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  return crypto.createHash("sha256").update(trimmed).digest("hex");
}

export function timingSafeEqualHex(
  expectedHex: string | null | undefined,
  actualHex: string | null | undefined,
): boolean {
  if (!expectedHex || !actualHex) return false;
  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(actualHex, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function extractSessionToken(
  request: Request,
  options?: { bodyToken?: string | null; allowQueryParam?: boolean },
): string | null {
  const bodyToken = options?.bodyToken?.trim();
  if (bodyToken) return bodyToken;
  const headerToken = request.headers.get("x-session-token")?.trim();
  if (headerToken) return headerToken;
  if (options?.allowQueryParam) {
    const queryToken = new URL(request.url).searchParams.get("session_token")?.trim();
    if (queryToken) return queryToken;
  }
  return null;
}

export function assertSessionOrAuth(
  principal: AuthPrincipal | null | undefined,
  sessionToken: string | null | undefined,
  message = "Authenticatie of een geldige sessietoken is vereist.",
): void {
  if (!principal && !sessionToken?.trim()) {
    throw new ApiError(401, "UNAUTHORIZED", message);
  }
}

export function assertHoldRouteAccess(
  principal: AuthPrincipal | null | undefined,
  hold: { userId: string | null; sessionTokenHash: string | null },
  sessionToken: string | null | undefined,
): { isOwner: boolean; isAdmin: boolean; isGuest: boolean } {
  assertSessionOrAuth(principal, sessionToken);

  const isOwner = Boolean(principal && hold.userId && hold.userId === principal.userId);
  const providedHash = hashSessionToken(sessionToken);
  const isGuest =
    hold.userId === null &&
    Boolean(
      hold.sessionTokenHash &&
        providedHash &&
        timingSafeEqualHex(hold.sessionTokenHash, providedHash),
    );
  const isAdmin = hasAdminPermission(principal, ADMIN_MODERATION_ROLES);

  if (!isOwner && !isGuest && isAdmin) {
    assertAdminAccess(principal, {
      allowedRoles: ADMIN_MODERATION_ROLES,
      requireMfa: isAdminMfaRequired(),
    });
  }

  if (!isOwner && !isGuest && !isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze reserveringshold.");
  }

  return { isOwner, isAdmin, isGuest };
}

export function assertBookingRouteAccess(
  principal: AuthPrincipal | null | undefined,
  booking: {
    customerId: string | null;
    partnerOrgId?: string | null;
    suite: { location: { partnerOrgId: string } };
    hold?: { sessionTokenHash: string | null } | null;
  },
  sessionToken: string | null | undefined,
): { isCustomer: boolean; isPartner: boolean; isAdmin: boolean; isGuest: boolean } {
  assertSessionOrAuth(principal, sessionToken);

  const isCustomer = Boolean(
    principal && booking.customerId && booking.customerId === principal.userId,
  );
  const isPartner = Boolean(
    principal &&
      canAccessPartnerOrg(principal, booking.suite.location.partnerOrgId) &&
      (!booking.partnerOrgId || canAccessPartnerOrg(principal, booking.partnerOrgId)),
  );
  const providedHash = hashSessionToken(sessionToken);
  const isGuest =
    booking.customerId === null &&
    Boolean(
      booking.hold?.sessionTokenHash &&
        providedHash &&
        timingSafeEqualHex(booking.hold.sessionTokenHash, providedHash),
    );
  const isAdmin = hasAdminPermission(principal, ADMIN_MODERATION_ROLES);

  if (!isCustomer && !isPartner && !isGuest && isAdmin) {
    assertAdminAccess(principal, {
      allowedRoles: ADMIN_MODERATION_ROLES,
      requireMfa: isAdminMfaRequired(),
    });
  }

  if (!isCustomer && !isPartner && !isGuest && !isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze boeking.");
  }

  return { isCustomer, isPartner, isAdmin, isGuest };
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
