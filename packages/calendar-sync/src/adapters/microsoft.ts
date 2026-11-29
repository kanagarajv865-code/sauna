import { DateTime } from "luxon";
import { generateOpaqueSecret, timingSafeEqualString } from "../crypto";
import {
  extractEigenSaunaBookingIdFromUid,
  resolveCalendarTimezone,
} from "../timezones";
import {
  CalendarProviderError,
  type CalendarProviderAdapter,
  type DecryptedCalendarConnection,
  type ExternalCalendarSummary,
  type InboundSyncResult,
  type NormalizedExternalEvent,
  type OAuthTokenSet,
  type OutboundBookingPayload,
  type WebhookSubscriptionState,
} from "../types";

const MS_AUTH_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MS_GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const MS_GRAPH_HOST = "graph.microsoft.com";
const MAX_MS_SYNC_PAGES = 50;

function assertValidMicrosoftGraphUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CalendarProviderError({
      code: "SSRF_BLOCKED",
      httpStatus: 400,
      message: "Ongeldige Microsoft Graph paginatie-URL geweigerd.",
    });
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname.toLowerCase() !== MS_GRAPH_HOST ||
    (parsed.port && parsed.port !== "443") ||
    parsed.username ||
    parsed.password
  ) {
    throw new CalendarProviderError({
      code: "SSRF_BLOCKED",
      httpStatus: 400,
      message: "Microsoft Graph paginatie-URL buiten graph.microsoft.com is geblokkeerd.",
    });
  }

  return parsed.toString();
}

const MS_SCOPES = ["Calendars.ReadWrite", "offline_access", "User.Read"];
const MS_EXTENDED_PROP_ID =
  "String {66f5a359-4659-4830-9070-00047ec6ac6e} Name eigensaunaBookingId";

// Microsoft Graph calendar subscription max lifetime is ~4,230 minutes (< 3 days).
// We request 4,200 minutes (2 days 22 hours) and renew every 12 hours when < 36h remain.
export const MS_SUBSCRIPTION_TTL_MINS = 4200;

interface MsGraphEvent {
  id?: string;
  iCalUId?: string;
  "@odata.etag"?: string;
  "@removed"?: { reason?: string };
  subject?: string;
  showAs?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  transactionId?: string;
  responseStatus?: { response?: string };
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  singleValueExtendedProperties?: Array<{ id?: string; value?: string }>;
}

interface MsDeltaResponse {
  value?: MsGraphEvent[];
  "@odata.nextLink"?: string;
  "@odata.deltaLink"?: string;
}

const DEFAULT_HTTP_TIMEOUT_MS = 15_000;

export interface MicrosoftGraphAdapterOptions {
  clientId?: string;
  clientSecret?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function classifyMicrosoftError(
  status: number,
  bodyText: string,
  context: "default" | "oauth" | "event_update" = "default",
): CalendarProviderError {
  const lower = bodyText.toLowerCase();

  if (
    context === "oauth" &&
    status === 400 &&
    (lower.includes("invalid_grant") ||
      lower.includes("interaction_required") ||
      lower.includes("consent_required") ||
      lower.includes("unauthorized_client") ||
      lower.includes("invalid_client") ||
      lower.includes("aadsts70008") ||
      lower.includes("aadsts50173") ||
      lower.includes("aadsts65001"))
  ) {
    return new CalendarProviderError({
      code: "AUTH_REVOKED",
      httpStatus: status,
      message: `Microsoft OAuth token revoked or expired (400): ${bodyText.slice(0, 200)}`,
    });
  }

  if (status === 401 || status === 403) {
    return new CalendarProviderError({
      code: "AUTH_REVOKED",
      httpStatus: status,
      message: `Microsoft Graph OAuth authorization failed (${status}): ${bodyText.slice(0, 200)}`,
    });
  }

  if (
    status === 410 ||
    lower.includes("syncstatenotfound") ||
    lower.includes("syncstateinvalid") ||
    lower.includes("resyncrequired")
  ) {
    if (context === "event_update" && status === 410) {
      return new CalendarProviderError({
        code: "EVENT_NOT_FOUND",
        httpStatus: status,
        message: `Microsoft calendar event gone (410): ${bodyText.slice(0, 200)}`,
      });
    }
    return new CalendarProviderError({
      code: "SYNC_TOKEN_EXPIRED",
      httpStatus: status,
      message: "Microsoft Graph deltaLink expired; full reconcile required.",
    });
  }

  if (context === "event_update" && status === 404) {
    return new CalendarProviderError({
      code: "EVENT_NOT_FOUND",
      httpStatus: status,
      message: `Microsoft calendar event not found (404): ${bodyText.slice(0, 200)}`,
    });
  }

  if (status === 404) {
    return new CalendarProviderError({
      code: "CALENDAR_NOT_FOUND",
      httpStatus: status,
      message: `Microsoft calendar or subscription not found (404): ${bodyText.slice(0, 200)}`,
    });
  }
  if (status === 429) {
    return new CalendarProviderError({
      code: "RATE_LIMITED",
      httpStatus: status,
      message: "Microsoft Graph API throttled (429).",
    });
  }
  return new CalendarProviderError({
    code: "UPSTREAM_UNAVAILABLE",
    httpStatus: status,
    message: `Microsoft Graph API error (${status}): ${bodyText.slice(0, 200)}`,
  });
}

function parseMsDateTime(
  dt: { dateTime?: string; timeZone?: string } | undefined,
  fallbackZone: string,
): Date | null {
  if (!dt?.dateTime) return null;
  const zone = resolveCalendarTimezone(dt.timeZone, fallbackZone);
  const parsed = DateTime.fromISO(dt.dateTime, { zone, setZone: true });
  if (parsed.isValid) {
    return parsed.toUTC().toJSDate();
  }
  const fallback = DateTime.fromISO(dt.dateTime, { zone: fallbackZone, setZone: true });
  return fallback.isValid ? fallback.toUTC().toJSDate() : null;
}

function extractMsLinkedBookingId(item: MsGraphEvent): string | null {
  if (item.transactionId) {
    const match = item.transactionId.match(/^(?:eigensauna|privesauna):(.+)$/);
    if (match?.[1]) return match[1];
  }
  const ext = item.singleValueExtendedProperties?.find(
    (p) =>
      p.id?.toLowerCase().includes("eigensaunabookingid") ||
      p.id?.toLowerCase().includes("privesaunabookingid"),
  );
  if (ext?.value) return ext.value;
  return extractEigenSaunaBookingIdFromUid(item.iCalUId);
}

function normalizeMsEvent(
  item: MsGraphEvent,
  timezone: string,
): NormalizedExternalEvent | null {
  if (!item.id) return null;

  const isDeleted = Boolean(item["@removed"]) || Boolean(item.isCancelled);
  const linkedBookingId = extractMsLinkedBookingId(item);

  if (isDeleted) {
    const epoch = new Date(0);
    return {
      externalEventId: item.id,
      etag: item["@odata.etag"] ?? null,
      title: item.subject ?? null,
      startUtc: parseMsDateTime(item.start, timezone) ?? epoch,
      endUtc: parseMsDateTime(item.end, timezone) ?? epoch,
      isBusy: false,
      isDeleted: true,
      linkedBookingId,
      rawPayload: item as unknown as Record<string, unknown>,
    };
  }

  const startUtc = parseMsDateTime(item.start, timezone);
  const endUtc = parseMsDateTime(item.end, timezone);
  if (!startUtc || !endUtc || endUtc.getTime() <= startUtc.getTime()) {
    return null;
  }

  const showAs = (item.showAs ?? "busy").toLowerCase();
  const isDeclined = item.responseStatus?.response?.toLowerCase() === "declined";
  const isBusy = !isDeclined && showAs !== "free";

  return {
    externalEventId: item.id,
    etag: item["@odata.etag"] ?? null,
    title: item.subject ?? null,
    startUtc,
    endUtc,
    isBusy,
    isDeleted: false,
    linkedBookingId,
    rawPayload: item as unknown as Record<string, unknown>,
  };
}

function buildMsEventPayload(
  booking: OutboundBookingPayload,
  options: { includeTransactionId: boolean },
) {
  return {
    subject: `EigenSauna ${booking.bookingNumber} — ${booking.customerFirstName} (${booking.guestCount}p)`,
    body: {
      contentType: "text",
      content: [
        `Bevestigde EigenSauna reservering (${booking.bookingNumber})`,
        `Suite: ${booking.suiteName} (${booking.locationName})`,
        `Gasten: ${booking.guestCount} | Duur: ${booking.durationMins} min`,
        `Beheer in partnerportaal: ${booking.dashboardUrl}`,
      ].join("\n"),
    },
    start: {
      dateTime: booking.guestStartUtc.toISOString().replace(/Z$/, ""),
      timeZone: "UTC",
    },
    end: {
      dateTime: booking.guestEndUtc.toISOString().replace(/Z$/, ""),
      timeZone: "UTC",
    },
    showAs: "busy",
    ...(options.includeTransactionId
      ? { transactionId: `eigensauna:${booking.bookingId}` }
      : {}),
    singleValueExtendedProperties: [
      {
        id: MS_EXTENDED_PROP_ID,
        value: booking.bookingId,
      },
    ],
  };
}

export class MicrosoftGraphAdapter implements CalendarProviderAdapter {
  public readonly provider = "MICROSOFT" as const;
  public readonly accessMode = "READ_WRITE" as const;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: MicrosoftGraphAdapterOptions = {}) {
    this.clientId = options.clientId ?? "";
    this.clientSecret = options.clientSecret ?? "";
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  }

  private async request(url: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: init?.signal ?? controller.signal,
      });
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      throw new CalendarProviderError({
        code: "UPSTREAM_UNAVAILABLE",
        message: isAbort
          ? `Microsoft Graph API request timed out after ${this.timeoutMs}ms.`
          : `Microsoft Graph API network error: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  getAuthorizationUrl(params: { state: string; redirectUri: string }): string {
    const url = new URL(MS_AUTH_URL);
    url.searchParams.set("client_id", this.clientId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", MS_SCOPES.join(" "));
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  async exchangeCode(code: string, redirectUri: string): Promise<OAuthTokenSet> {
    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      scope: MS_SCOPES.join(" "),
    });

    const response = await this.request(MS_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text(), "oauth");
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresAt: data.expires_in
        ? new Date(Date.now() + data.expires_in * 1000)
        : null,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokenSet> {
    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
      scope: MS_SCOPES.join(" "),
    });

    const response = await this.request(MS_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text(), "oauth");
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? refreshToken,
      expiresAt: data.expires_in
        ? new Date(Date.now() + data.expires_in * 1000)
        : null,
    };
  }

  async listCalendars(tokens: OAuthTokenSet): Promise<readonly ExternalCalendarSummary[]> {
    const response = await this.request(`${MS_GRAPH_BASE}/me/calendars`, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text());
    }

    const data = (await response.json()) as {
      value?: Array<{
        id?: string;
        name?: string;
        isDefaultCalendar?: boolean;
        canEdit?: boolean;
      }>;
    };

    return (data.value ?? [])
      .filter((item): item is { id: string; name?: string; isDefaultCalendar?: boolean; canEdit?: boolean } =>
        Boolean(item.id),
      )
      .map((item) => ({
        externalCalendarId: item.id,
        name: item.name ?? item.id,
        isPrimary: Boolean(item.isDefaultCalendar),
        accessRole: item.canEdit ? "writer" : "reader",
      }));
  }

  async pullChanges(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult> {
    if (!connection.syncCursor) {
      return this.fullReconcile(connection, options);
    }

    return this.fetchDeltaPages(connection, connection.syncCursor, false);
  }

  async fullReconcile(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult> {
    const now = options?.now ?? new Date();
    const startDateTime = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
    const endDateTime = new Date(now.getTime() + 180 * 24 * 60 * 60_000).toISOString();

    const calPath = connection.externalCalendarId
      ? `/me/calendars/${encodeURIComponent(connection.externalCalendarId)}/calendarView/delta`
      : `/me/calendarView/delta`;

    const url = new URL(`${MS_GRAPH_BASE}${calPath}`);
    url.searchParams.set("startDateTime", startDateTime);
    url.searchParams.set("endDateTime", endDateTime);

    return this.fetchDeltaPages(connection, url.toString(), true);
  }

  private async fetchDeltaPages(
    connection: DecryptedCalendarConnection,
    initialUrl: string,
    isFullSnapshot: boolean,
  ): Promise<InboundSyncResult> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Microsoft Graph access token.",
      });
    }

    const events: NormalizedExternalEvent[] = [];
    const seenUrls = new Set<string>();
    let nextUrl: string | undefined = assertValidMicrosoftGraphUrl(initialUrl);
    let deltaLink: string | null = isFullSnapshot ? null : connection.syncCursor;
    let pageCount = 0;

    while (nextUrl) {
      pageCount += 1;
      if (pageCount > MAX_MS_SYNC_PAGES) {
        throw new CalendarProviderError({
          code: "INVALID_RESPONSE",
          message: `Microsoft Graph pagination exceeded ${MAX_MS_SYNC_PAGES} pages.`,
        });
      }
      const safeUrl = assertValidMicrosoftGraphUrl(nextUrl);
      if (seenUrls.has(safeUrl)) {
        throw new CalendarProviderError({
          code: "UPSTREAM_UNAVAILABLE",
          message: "Microsoft Graph pagination returned a duplicate @odata.nextLink.",
        });
      }
      seenUrls.add(safeUrl);

      const response = await this.request(safeUrl, {
        redirect: "manual",
        headers: {
          Authorization: `Bearer ${connection.accessToken}`,
          Prefer: 'outlook.timezone="UTC"',
        },
      });

      if (!response.ok) {
        throw classifyMicrosoftError(response.status, await response.text());
      }

      const payload = (await response.json()) as MsDeltaResponse;
      for (const item of payload.value ?? []) {
        const normalized = normalizeMsEvent(item, connection.timezone);
        if (normalized) {
          events.push(normalized);
        }
      }

      if (payload["@odata.deltaLink"]) {
        deltaLink = assertValidMicrosoftGraphUrl(payload["@odata.deltaLink"]);
      }
      nextUrl = payload["@odata.nextLink"]
        ? assertValidMicrosoftGraphUrl(payload["@odata.nextLink"])
        : undefined;
    }

    return {
      events,
      nextCursor: deltaLink,
      isFullSnapshot,
    };
  }

  async createEvent(
    connection: DecryptedCalendarConnection,
    booking: OutboundBookingPayload,
  ): Promise<{ externalEventId: string; etag?: string | null }> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Microsoft Graph access token.",
      });
    }

    const calPath = connection.externalCalendarId
      ? `/me/calendars/${encodeURIComponent(connection.externalCalendarId)}/events`
      : `/me/events`;

    const response = await this.request(`${MS_GRAPH_BASE}${calPath}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildMsEventPayload(booking, { includeTransactionId: true })),
    });

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text());
    }

    const data = (await response.json()) as { id: string; "@odata.etag"?: string };
    return { externalEventId: data.id, etag: data["@odata.etag"] ?? null };
  }

  async updateEvent(
    connection: DecryptedCalendarConnection,
    externalEventId: string,
    booking: OutboundBookingPayload,
  ): Promise<{ etag?: string | null }> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Microsoft Graph access token.",
      });
    }

    const eventPath = connection.externalCalendarId
      ? `/me/calendars/${encodeURIComponent(connection.externalCalendarId)}/events/${encodeURIComponent(externalEventId)}`
      : `/me/events/${encodeURIComponent(externalEventId)}`;

    const response = await this.request(
      `${MS_GRAPH_BASE}${eventPath}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${connection.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildMsEventPayload(booking, { includeTransactionId: false })),
      },
    );

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text(), "event_update");
    }

    const data = (await response.json()) as { "@odata.etag"?: string };
    return { etag: data["@odata.etag"] ?? null };
  }

  async deleteEvent(
    connection: DecryptedCalendarConnection,
    externalEventId: string,
  ): Promise<void> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Microsoft Graph access token.",
      });
    }

    const eventPath = connection.externalCalendarId
      ? `/me/calendars/${encodeURIComponent(connection.externalCalendarId)}/events/${encodeURIComponent(externalEventId)}`
      : `/me/events/${encodeURIComponent(externalEventId)}`;

    const response = await this.request(
      `${MS_GRAPH_BASE}${eventPath}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${connection.accessToken}` },
      },
    );

    if (response.status === 404 || response.status === 410) {
      return;
    }

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text());
    }
  }

  async registerWebhook(
    connection: DecryptedCalendarConnection,
    webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Microsoft Graph access token.",
      });
    }

    const now = options?.now ?? new Date();
    const expiresAt = new Date(now.getTime() + MS_SUBSCRIPTION_TTL_MINS * 60_000);
    const secret = generateOpaqueSecret(24);
    const resource = connection.externalCalendarId
      ? `/me/calendars/${connection.externalCalendarId}/events`
      : `/me/events`;

    const response = await this.request(`${MS_GRAPH_BASE}/subscriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        changeType: "created,updated,deleted",
        notificationUrl: webhookUrl,
        resource,
        expirationDateTime: expiresAt.toISOString(),
        clientState: secret,
      }),
    });

    if (!response.ok) {
      throw classifyMicrosoftError(response.status, await response.text());
    }

    const data = (await response.json()) as {
      id: string;
      resource?: string;
      expirationDateTime?: string;
    };

    return {
      channelId: data.id,
      resourceId: data.resource ?? resource,
      secret,
      expiresAt: data.expirationDateTime ? new Date(data.expirationDateTime) : expiresAt,
    };
  }

  async renewWebhook(
    connection: DecryptedCalendarConnection,
    webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Microsoft Graph access token.",
      });
    }

    if (!connection.webhookChannelId || !connection.webhookSecret) {
      return this.registerWebhook(connection, webhookUrl, options);
    }

    const now = options?.now ?? new Date();
    const expiresAt = new Date(now.getTime() + MS_SUBSCRIPTION_TTL_MINS * 60_000);

    const response = await this.request(
      `${MS_GRAPH_BASE}/subscriptions/${encodeURIComponent(connection.webhookChannelId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${connection.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          expirationDateTime: expiresAt.toISOString(),
        }),
      },
    );

    if (response.status === 404 || response.status === 410) {
      // Subscription already expired on Microsoft side — re-create cleanly
      return this.registerWebhook(connection, webhookUrl, options);
    }

    if (!response.ok) {
      const errText = await response.text();
      if (
        response.status === 400 &&
        errText.toLowerCase().includes("subscriptionnotfound")
      ) {
        return this.registerWebhook(connection, webhookUrl, options);
      }
      throw classifyMicrosoftError(response.status, errText);
    }

    const data = (await response.json()) as { expirationDateTime?: string };
    return {
      channelId: connection.webhookChannelId,
      resourceId: connection.webhookResourceId,
      secret: connection.webhookSecret,
      expiresAt: data.expirationDateTime ? new Date(data.expirationDateTime) : expiresAt,
    };
  }

  verifyWebhookRequest(
    _headers: Headers,
    rawBody: string,
    connection: DecryptedCalendarConnection,
  ): boolean {
    if (!connection.webhookChannelId || !connection.webhookSecret) {
      return false;
    }

    let parsed: { value?: Array<{ subscriptionId?: string; clientState?: string }> };
    try {
      parsed = JSON.parse(rawBody) as {
        value?: Array<{ subscriptionId?: string; clientState?: string }>;
      };
    } catch {
      return false;
    }

    const items = parsed.value ?? [];
    if (items.length === 0) return false;

    const matching = items.filter(
      (item) =>
        typeof item.subscriptionId === "string" &&
        timingSafeEqualString(item.subscriptionId, connection.webhookChannelId!),
    );
    if (matching.length === 0) return false;

    return matching.every(
      (item) =>
        typeof item.clientState === "string" &&
        timingSafeEqualString(item.clientState, connection.webhookSecret!),
    );
  }
}
