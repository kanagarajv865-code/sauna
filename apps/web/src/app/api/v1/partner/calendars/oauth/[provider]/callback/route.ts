import { NextResponse } from "next/server";
import {
  connectOAuthCalendar,
  createCalendarAdapter,
  decryptCalendarConnection,
  encryptSecret,
  syncInboundConnection,
  verifyOAuthState,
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

interface OAuthStatePayload extends Record<string, unknown> {
  provider: "GOOGLE" | "MICROSOFT";
  suiteId: string;
  partnerOrgId: string;
  userId: string;
  returnTo?: string;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const url = new URL(request.url);
  const env = parseEnv();
  const formatJson = url.searchParams.get("format") === "json";
  const acceptHtml = (request.headers.get("accept") ?? "").includes("text/html");
  const stateRaw = url.searchParams.get("state")?.trim();

  // Attempt to extract returnTo early so provider cancellations/errors redirect cleanly in browsers
  let verifiedState: OAuthStatePayload | null = null;
  if (stateRaw) {
    try {
      verifiedState = verifyOAuthState<OAuthStatePayload>(stateRaw);
    } catch {
      verifiedState = null;
    }
  }

  const returnPath = sanitizePartnerReturnPath(verifiedState?.returnTo ?? null);
  const shouldRedirect = !formatJson && (returnPath !== null || acceptHtml);
  const fallbackReturnPath = returnPath ?? "/partner/kalender";

  const executeCallback = async () => {
    const { provider: rawProvider } = await context.params;
    const provider = parseOAuthProvider(rawProvider);
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const oauthErrorParam = url.searchParams.get("error")?.trim();
    if (oauthErrorParam) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Agendakoppeling is geannuleerd of geweigerd bij de externe provider.",
      );
    }

    const code = url.searchParams.get("code")?.trim();
    const selectedCalendarId = url.searchParams.get("calendarId")?.trim();

    if (!code || !stateRaw) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "OAuth parameters 'code' en 'state' zijn verplicht.",
      );
    }

    const state = verifiedState ?? verifyOAuthState<OAuthStatePayload>(stateRaw);
    if (state.provider !== provider) {
      throw new ApiError(400, "INVALID_OAUTH_STATE", "OAuth-provider komt niet overeen met state.");
    }

    if (state.userId !== principal!.userId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "OAuth-state behoort tot een andere gebruiker.",
      );
    }

    assertPartnerOrgAccess(principal, state.partnerOrgId, PARTNER_MANAGER_ROLES);

    await enforceRateLimits([
      {
        request,
        scope: "partner-oauth-callback-ip",
        limit: 15,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-oauth-callback-user",
        limit: 10,
        windowMs: 60_000,
        subjectKey: principal!.userId,
      },
    ]);

    const suite = await prisma.suite.findUnique({
      where: { id: state.suiteId },
      include: { location: true },
    });
    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }
    if (suite.location.partnerOrgId !== state.partnerOrgId) {
      throw new ApiError(
        403,
        "TENANT_ISOLATION_VIOLATION",
        "Suite behoort niet tot deze partnerorganisatie.",
      );
    }
    const adapter = createCalendarAdapter(provider, env);
    if (!adapter.exchangeCode || !adapter.listCalendars) {
      throw new ApiError(
        500,
        "PROVIDER_CONFIG_ERROR",
        "OAuth code-uitwisseling wordt niet ondersteund.",
      );
    }

    const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const redirectUri = `${baseUrl}/api/v1/partner/calendars/oauth/${provider.toLowerCase()}/callback`;

    const tokens = await adapter.exchangeCode(code, redirectUri);
    const calendars = await adapter.listCalendars(tokens);
    const chosen =
      (selectedCalendarId
        ? calendars.find((c) => c.externalCalendarId === selectedCalendarId)
        : undefined) ??
      calendars.find((c) => c.isPrimary) ??
      calendars[0];

    if (!chosen) {
      throw new ApiError(
        404,
        "CALENDAR_NOT_FOUND",
        "Geen geschikte agenda gevonden op dit account.",
      );
    }

    const connection = await connectOAuthCalendar({
      partnerOrgId: state.partnerOrgId,
      suiteId: suite.id,
      provider,
      externalCalendarId: chosen.externalCalendarId,
      externalCalendarName: chosen.name,
      tokens,
    });

    // Register push webhook if supported (best-effort; periodic reconciliation backs it up)
    if (adapter.registerWebhook) {
      try {
        const webhookUrl = `${baseUrl}/api/v1/webhooks/calendars/${provider.toLowerCase()}`;
        const decrypted = decryptCalendarConnection(
          connection,
          suite.location.timezone ?? "Europe/Amsterdam",
        );
        const watch = await adapter.registerWebhook(decrypted, webhookUrl);
        await prisma.calendarConnection.update({
          where: { id: connection.id },
          data: {
            webhookChannelId: watch.channelId,
            webhookResourceId: watch.resourceId ?? null,
            webhookSecretEnc: encryptSecret(watch.secret, { aad: `calconn:${connection.id}` }),
            webhookExpiresAt: watch.expiresAt,
          },
        });
      } catch {
        // Non-fatal: 15-minute reconciliation remains active
      }
    }

    const initialSync = await syncInboundConnection({
      connectionId: connection.id,
      adapter,
      forceFullReconcile: true,
    });

    return {
      connection: {
        id: connection.id,
        provider: connection.provider,
        accessMode: connection.accessMode,
        externalCalendarId: connection.externalCalendarId,
        externalCalendarName: connection.externalCalendarName,
        healthStatus: initialSync.healthStatus,
      },
      availableCalendars: calendars,
      initialSync,
    };
  };

  if (!shouldRedirect) {
    return runApiHandler(executeCallback);
  }

  try {
    const result = await executeCallback();
    const dest = buildPartnerAppRedirectUrl(fallbackReturnPath, env.NEXT_PUBLIC_APP_URL);
    dest.searchParams.set("oauthConnected", result.connection.provider.toLowerCase());
    if (result.initialSync.status === "FAILED") {
      dest.searchParams.set(
        "oauthError",
        result.initialSync.errorMessage ??
          "Agenda gekoppeld, maar de eerste synchronisatie is mislukt.",
      );
    }
    return NextResponse.redirect(dest, 302);
  } catch (err) {
    const message =
      err instanceof ApiError
        ? err.message
        : "Agendakoppeling afronden mislukt. Probeer het opnieuw.";
    const dest = buildPartnerAppRedirectUrl(fallbackReturnPath, env.NEXT_PUBLIC_APP_URL);
    dest.searchParams.set("oauthError", message);
    return NextResponse.redirect(dest, 302);
  }
}
