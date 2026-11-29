import { NextResponse } from "next/server";
import {
  createCalendarAdapter,
  signOAuthState,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  parseEnv,
  PARTNER_MANAGER_ROLES,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";
import {
  buildPartnerAppRedirectUrl,
  sanitizePartnerReturnPath,
} from "@/lib/partner-validation";

export const dynamic = "force-dynamic";

function parseOAuthProvider(raw: string): "GOOGLE" | "MICROSOFT" {
  const upper = raw.trim().toUpperCase();
  if (upper === "GOOGLE" || upper === "MICROSOFT") {
    return upper;
  }
  throw new ApiError(400, "VALIDATION_ERROR", "Provider moet 'google' of 'microsoft' zijn.");
}

function shouldRedirectBrowser(request: Request, url: URL): boolean {
  if (url.searchParams.get("format") === "json") {
    return false;
  }
  if (url.searchParams.get("redirect") === "1" || url.searchParams.get("returnTo")) {
    return true;
  }
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html");
}

function redirectWithOAuthError(appUrl: string, returnPath: string, message: string) {
  const dest = buildPartnerAppRedirectUrl(returnPath, appUrl);
  dest.searchParams.set("oauthError", message);
  return NextResponse.redirect(dest, 302);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const url = new URL(request.url);
  const env = parseEnv();
  const browserRedirect = shouldRedirectBrowser(request, url);
  const returnPath = sanitizePartnerReturnPath(url.searchParams.get("returnTo")) ?? "/partner/kalender";

  const executeStart = async (includeReturnTo: boolean) => {
    const { provider: rawProvider } = await context.params;
    const provider = parseOAuthProvider(rawProvider);

    // Authenticate and verify partner role BEFORE querying suite records (prevents suite-ID oracle)
    const principal = await getServerAuthPrincipal(request.headers);
    const activeMemberships = assertAnyPartnerAccess(principal);
    if (!activeMemberships.some((m) => PARTNER_MANAGER_ROLES.includes(m.role))) {
      throw new ApiError(403, "FORBIDDEN", "Onvoldoende partnerrechten voor deze actie.");
    }

    await enforceRateLimits([
      {
        request,
        scope: "partner-oauth-start-ip",
        limit: 15,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-oauth-start-user",
        limit: 10,
        windowMs: 60_000,
        subjectKey: principal!.userId,
      },
    ]);

    const suiteId = url.searchParams.get("suiteId")?.trim();
    if (!suiteId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        includeReturnTo
          ? "Kies eerst een suite om een agenda te koppelen."
          : "Queryparameter suiteId is verplicht.",
      );
    }

    const suite = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    const membership = assertPartnerOrgAccess(
      principal,
      suite.location.partnerOrgId,
      PARTNER_MANAGER_ROLES,
    );
    const adapter = createCalendarAdapter(provider, env);

    if (!adapter.getAuthorizationUrl) {
      throw new ApiError(
        500,
        "PROVIDER_CONFIG_ERROR",
        "OAuth wordt niet ondersteund voor deze provider.",
      );
    }

    const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const redirectUri = `${baseUrl}/api/v1/partner/calendars/oauth/${provider.toLowerCase()}/callback`;
    const state = signOAuthState({
      provider,
      suiteId: suite.id,
      partnerOrgId: membership.partnerOrgId,
      userId: principal!.userId,
      ...(includeReturnTo ? { returnTo: returnPath } : {}),
    });

    const authorizationUrl = adapter.getAuthorizationUrl({ state, redirectUri });

    return {
      provider,
      mode: env.CALENDAR_PROVIDER_MODE,
      authorizationUrl,
      redirectUri,
    };
  };

  if (!browserRedirect) {
    return runApiHandler(() => executeStart(false));
  }

  try {
    const { authorizationUrl } = await executeStart(true);
    return NextResponse.redirect(authorizationUrl, 302);
  } catch (err) {
    const message =
      err instanceof ApiError
        ? err.message
        : "Kon agendakoppeling niet starten. Probeer het opnieuw.";
    return redirectWithOAuthError(env.NEXT_PUBLIC_APP_URL, returnPath, message);
  }
}
