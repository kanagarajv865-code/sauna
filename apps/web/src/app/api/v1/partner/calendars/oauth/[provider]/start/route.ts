import {
  createCalendarAdapter,
  signOAuthState,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertPartnerOrgAccess,
  parseEnv,
  PARTNER_MANAGER_ROLES,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function parseOAuthProvider(raw: string): "GOOGLE" | "MICROSOFT" {
  const upper = raw.trim().toUpperCase();
  if (upper === "GOOGLE" || upper === "MICROSOFT") {
    return upper;
  }
  throw new ApiError(400, "VALIDATION_ERROR", "Provider moet 'google' of 'microsoft' zijn.");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  return runApiHandler(async () => {
    const { provider: rawProvider } = await context.params;
    const provider = parseOAuthProvider(rawProvider);
    const principal = await getServerAuthPrincipal(request.headers);

    const url = new URL(request.url);
    const suiteId = url.searchParams.get("suiteId")?.trim();
    if (!suiteId) {
      throw new ApiError(400, "VALIDATION_ERROR", "Queryparameter suiteId is verplicht.");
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
    const env = parseEnv();
    const adapter = createCalendarAdapter(provider, env);

    if (!adapter.getAuthorizationUrl) {
      throw new ApiError(500, "PROVIDER_CONFIG_ERROR", "OAuth wordt niet ondersteund voor deze provider.");
    }

    const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const redirectUri = `${baseUrl}/api/v1/partner/calendars/oauth/${provider.toLowerCase()}/callback`;
    const state = signOAuthState({
      provider,
      suiteId: suite.id,
      partnerOrgId: membership.partnerOrgId,
      userId: principal!.userId,
    });

    const authorizationUrl = adapter.getAuthorizationUrl({ state, redirectUri });

    return {
      provider,
      mode: env.CALENDAR_PROVIDER_MODE,
      authorizationUrl,
      redirectUri,
    };
  });
}
