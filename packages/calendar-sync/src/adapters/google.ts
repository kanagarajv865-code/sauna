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

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_API_BASE = "https://www.googleapis.com/calendar/v3";
const MAX_GOOGLE_SYNC_PAGES = 50;

const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];

interface GoogleEventDateTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

interface GoogleEventItem {
  id?: string;
  iCalUID?: string;
  etag?: string;
  status?: string;
  summary?: string;
  transparency?: string;
  start?: GoogleEventDateTime;
  end?: GoogleEventDateTime;
  attendees?: Array<{
    self?: boolean;
    responseStatus?: string;
  }>;
  extendedProperties?: {
    private?: Record<string, string>;
  };
}

interface GoogleEventsListResponse {
  items?: GoogleEventItem[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

const DEFAULT_HTTP_TIMEOUT_MS = 15_000;

export interface GoogleCalendarAdapterOptions {
  clientId?: string;
  clientSecret?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function classifyGoogleError(
  status: number,
  bodyText: string,
  context: "default" | "oauth" | "event_update" = "default",
): CalendarProviderError {
  const lower = bodyText.toLowerCase();

  if (
    context === "oauth" &&
    status === 400 &&
    (lower.includes("invalid_grant") ||
      lower.includes("unauthorized_client") ||
      lower.includes("invalid_client"))
  ) {
    return new CalendarProviderError({
      code: "AUTH_REVOKED",
      httpStatus: status,
      message: `Google OAuth token revoked or invalid (400): ${bodyText.slice(0, 200)}`,
    });
  }

  if (
    status === 403 &&
    (lower.includes("ratelimitexceeded") ||
      lower.includes("userratelimitexceeded") ||
      lower.includes("quotaexceeded") ||
      lower.includes("dailylimitexceeded"))
  ) {
    return new CalendarProviderError({
      code: "RATE_LIMITED",
      httpStatus: status,
      message: `Google Calendar API rate limit exceeded (403): ${bodyText.slice(0, 200)}`,
    });
  }

  if (status === 401 || status === 403) {
    return new CalendarProviderError({
      code: "AUTH_REVOKED",
      httpStatus: status,
      message: `Google Calendar OAuth authorization failed (${status}): ${bodyText.slice(0, 200)}`,
    });
  }

  if (context === "event_update" && (status === 404 || status === 410)) {
    return new CalendarProviderError({
      code: "EVENT_NOT_FOUND",
      httpStatus: status,
      message: `Google Calendar event not found or deleted (${status}): ${bodyText.slice(0, 200)}`,
    });
  }

  if (status === 404) {
    return new CalendarProviderError({
      code: "CALENDAR_NOT_FOUND",
      httpStatus: status,
      message: `Google Calendar not found (404): ${bodyText.slice(0, 200)}`,
    });
  }
  if (status === 410) {
    return new CalendarProviderError({
      code: "SYNC_TOKEN_EXPIRED",
      httpStatus: status,
      message: "Google Calendar syncToken expired (410 Gone); full reconcile required.",
    });
  }
  if (status === 429) {
    return new CalendarProviderError({
      code: "RATE_LIMITED",
      httpStatus: status,
      message: "Google Calendar API rate limit exceeded (429).",
    });
  }
  return new CalendarProviderError({
    code: "UPSTREAM_UNAVAILABLE",
    httpStatus: status,
    message: `Google Calendar API error (${status}): ${bodyText.slice(0, 200)}`,
  });
}

function parseGoogleDateTime(
  dt: GoogleEventDateTime | undefined,
  fallbackZone: string,
): Date | null {
  if (!dt) return null;
  const resolvedZone = resolveCalendarTimezone(dt.timeZone, fallbackZone);
  if (dt.dateTime) {
    const parsed = DateTime.fromISO(dt.dateTime, { zone: resolvedZone, setZone: true });
    return parsed.isValid ? parsed.toUTC().toJSDate() : null;
  }
  if (dt.date) {
    const parsed = DateTime.fromISO(dt.date, { zone: resolvedZone });
    return parsed.isValid ? parsed.toUTC().toJSDate() : null;
  }
  return null;
}

function normalizeGoogleEvent(
  item: GoogleEventItem,
  timezone: string,
): NormalizedExternalEvent | null {
  if (!item.id) return null;

  const isDeleted = item.status === "cancelled";
  const linkedBookingId =
    item.extendedProperties?.private?.eigensaunaBookingId ??
    item.extendedProperties?.private?.privesaunaBookingId ??
    extractEigenSaunaBookingIdFromUid(item.iCalUID) ??
    null;

  if (isDeleted) {
    // Deleted Google events often omit start/end; use placeholder dates while marking isDeleted=true
    const epoch = new Date(0);
    return {
      externalEventId: item.id,
      etag: item.etag ?? null,
      title: item.summary ?? null,
      startUtc: parseGoogleDateTime(item.start, timezone) ?? epoch,
      endUtc: parseGoogleDateTime(item.end, timezone) ?? epoch,
      isBusy: false,
      isDeleted: true,
      linkedBookingId,
      rawPayload: item as unknown as Record<string, unknown>,
    };
  }

  const startUtc = parseGoogleDateTime(item.start, timezone);
  const endUtc = parseGoogleDateTime(item.end, timezone);
  if (!startUtc || !endUtc || endUtc.getTime() <= startUtc.getTime()) {
    return null;
  }

  const selfDeclined = Boolean(
    item.attendees?.some((a) => a.self && a.responseStatus === "declined"),
  );
  const isBusy = !selfDeclined && item.transparency !== "transparent";
  return {
    externalEventId: item.id,
    etag: item.etag ?? null,
    title: item.summary ?? null,
    startUtc,
    endUtc,
    isBusy,
    isDeleted: false,
    linkedBookingId,
    rawPayload: item as unknown as Record<string, unknown>,
  };
}

function buildGoogleEventPayload(booking: OutboundBookingPayload) {
  return {
    summary: `EigenSauna ${booking.bookingNumber} — ${booking.customerFirstName} (${booking.guestCount}p)`,
    description: [
      `Bevestigde EigenSauna reservering (${booking.bookingNumber})`,
      `Suite: ${booking.suiteName} (${booking.locationName})`,
      `Gasten: ${booking.guestCount} | Duur: ${booking.durationMins} min`,
      `Beheer in partnerportaal: ${booking.dashboardUrl}`,
    ].join("\n"),
    start: {
      dateTime: booking.guestStartUtc.toISOString(),
      timeZone: "UTC",
    },
    end: {
      dateTime: booking.guestEndUtc.toISOString(),
      timeZone: "UTC",
    },
    transparency: "opaque",
    extendedProperties: {
      private: {
        eigensaunaBookingId: booking.bookingId,
        privesaunaBookingId: booking.bookingId,
        eigensaunaEnv: booking.environment ?? "development",
      },
    },
  };
}

export class GoogleCalendarAdapter implements CalendarProviderAdapter {
  public readonly provider = "GOOGLE" as const;
  public readonly accessMode = "READ_WRITE" as const;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: GoogleCalendarAdapterOptions = {}) {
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
          ? `Google Calendar API request timed out after ${this.timeoutMs}ms.`
          : `Google Calendar API network error: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  getAuthorizationUrl(params: { state: string; redirectUri: string }): string {
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set("client_id", this.clientId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", GOOGLE_SCOPES.join(" "));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  async exchangeCode(code: string, redirectUri: string): Promise<OAuthTokenSet> {
    const body = new URLSearchParams({
      code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });

    const response = await this.request(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text(), "oauth");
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
      refresh_token: refreshToken,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      grant_type: "refresh_token",
    });

    const response = await this.request(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text(), "oauth");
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
    const response = await this.request(`${GOOGLE_API_BASE}/users/me/calendarList`, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text());
    }

    const data = (await response.json()) as {
      items?: Array<{
        id?: string;
        summary?: string;
        primary?: boolean;
        accessRole?: string;
      }>;
    };

    return (data.items ?? [])
      .filter((item): item is { id: string; summary?: string; primary?: boolean; accessRole?: string } =>
        Boolean(item.id),
      )
      .map((item) => ({
        externalCalendarId: item.id,
        name: item.summary ?? item.id,
        isPrimary: Boolean(item.primary),
        ...(item.accessRole !== undefined ? { accessRole: item.accessRole } : {}),
      }));
  }

  async pullChanges(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult> {
    if (!connection.syncCursor) {
      return this.fullReconcile(connection, options);
    }

    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Google OAuth access token.",
      });
    }

    const calendarId = encodeURIComponent(connection.externalCalendarId ?? "primary");
    const events: NormalizedExternalEvent[] = [];
    const seenPageTokens = new Set<string>();
    let pageToken: string | undefined;
    let nextSyncToken: string | null = connection.syncCursor;
    let pageCount = 0;

    do {
      pageCount += 1;
      if (pageCount > MAX_GOOGLE_SYNC_PAGES) {
        throw new CalendarProviderError({
          code: "INVALID_RESPONSE",
          message: `Google Calendar pagination exceeded ${MAX_GOOGLE_SYNC_PAGES} pages.`,
        });
      }

      const url = new URL(`${GOOGLE_API_BASE}/calendars/${calendarId}/events`);
      url.searchParams.set("syncToken", connection.syncCursor);
      url.searchParams.set("showDeleted", "true");
      url.searchParams.set("maxResults", "250");
      if (pageToken) {
        url.searchParams.set("pageToken", pageToken);
      }

      const response = await this.request(url.toString(), {
        headers: { Authorization: `Bearer ${connection.accessToken}` },
      });

      if (!response.ok) {
        throw classifyGoogleError(response.status, await response.text());
      }

      const payload = (await response.json()) as GoogleEventsListResponse;
      for (const item of payload.items ?? []) {
        const normalized = normalizeGoogleEvent(item, connection.timezone);
        if (normalized) {
          events.push(normalized);
        }
      }

      if (payload.nextPageToken) {
        if (seenPageTokens.has(payload.nextPageToken)) {
          throw new CalendarProviderError({
            code: "UPSTREAM_UNAVAILABLE",
            message: "Google Calendar pagination returned a duplicate pageToken.",
          });
        }
        seenPageTokens.add(payload.nextPageToken);
      }
      pageToken = payload.nextPageToken;
      if (payload.nextSyncToken) {
        nextSyncToken = payload.nextSyncToken;
      }
    } while (pageToken);

    return {
      events,
      nextCursor: nextSyncToken,
      isFullSnapshot: false,
    };
  }

  async fullReconcile(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Google OAuth access token.",
      });
    }

    const now = options?.now ?? new Date();
    const timeMin = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
    const timeMax = new Date(now.getTime() + 180 * 24 * 60 * 60_000).toISOString();
    const calendarId = encodeURIComponent(connection.externalCalendarId ?? "primary");

    const events: NormalizedExternalEvent[] = [];
    const seenPageTokens = new Set<string>();
    let pageToken: string | undefined;
    let nextSyncToken: string | null = null;
    let pageCount = 0;

    do {
      pageCount += 1;
      if (pageCount > MAX_GOOGLE_SYNC_PAGES) {
        throw new CalendarProviderError({
          code: "INVALID_RESPONSE",
          message: `Google Calendar full reconcile pagination exceeded ${MAX_GOOGLE_SYNC_PAGES} pages.`,
        });
      }

      const url = new URL(`${GOOGLE_API_BASE}/calendars/${calendarId}/events`);
      url.searchParams.set("singleEvents", "true");
      url.searchParams.set("showDeleted", "true");
      url.searchParams.set("timeMin", timeMin);
      url.searchParams.set("timeMax", timeMax);
      url.searchParams.set("maxResults", "250");
      if (pageToken) {
        url.searchParams.set("pageToken", pageToken);
      }

      const response = await this.request(url.toString(), {
        headers: { Authorization: `Bearer ${connection.accessToken}` },
      });

      if (!response.ok) {
        throw classifyGoogleError(response.status, await response.text());
      }

      const payload = (await response.json()) as GoogleEventsListResponse;
      for (const item of payload.items ?? []) {
        const normalized = normalizeGoogleEvent(item, connection.timezone);
        if (normalized) {
          events.push(normalized);
        }
      }

      if (payload.nextPageToken) {
        if (seenPageTokens.has(payload.nextPageToken)) {
          throw new CalendarProviderError({
            code: "UPSTREAM_UNAVAILABLE",
            message: "Google Calendar full reconcile returned a duplicate pageToken.",
          });
        }
        seenPageTokens.add(payload.nextPageToken);
      }
      pageToken = payload.nextPageToken;
      if (payload.nextSyncToken) {
        nextSyncToken = payload.nextSyncToken;
      }
    } while (pageToken);

    return {
      events,
      nextCursor: nextSyncToken,
      isFullSnapshot: true,
    };
  }

  async createEvent(
    connection: DecryptedCalendarConnection,
    booking: OutboundBookingPayload,
  ): Promise<{ externalEventId: string; etag?: string | null }> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Google OAuth access token.",
      });
    }

    const calendarId = encodeURIComponent(connection.externalCalendarId ?? "primary");
    const response = await this.request(`${GOOGLE_API_BASE}/calendars/${calendarId}/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildGoogleEventPayload(booking)),
    });

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text());
    }

    const data = (await response.json()) as { id: string; etag?: string };
    return { externalEventId: data.id, etag: data.etag ?? null };
  }

  async updateEvent(
    connection: DecryptedCalendarConnection,
    externalEventId: string,
    booking: OutboundBookingPayload,
  ): Promise<{ etag?: string | null }> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Google OAuth access token.",
      });
    }

    const calendarId = encodeURIComponent(connection.externalCalendarId ?? "primary");
    const response = await this.request(
      `${GOOGLE_API_BASE}/calendars/${calendarId}/events/${encodeURIComponent(externalEventId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${connection.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildGoogleEventPayload(booking)),
      },
    );

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text(), "event_update");
    }

    const data = (await response.json()) as { etag?: string };
    return { etag: data.etag ?? null };
  }

  async deleteEvent(
    connection: DecryptedCalendarConnection,
    externalEventId: string,
  ): Promise<void> {
    if (!connection.accessToken) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        message: "Missing Google OAuth access token.",
      });
    }

    const calendarId = encodeURIComponent(connection.externalCalendarId ?? "primary");
    const response = await this.request(
      `${GOOGLE_API_BASE}/calendars/${calendarId}/events/${encodeURIComponent(externalEventId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${connection.accessToken}` },
      },
    );

    // 404 or 410 on delete means the event is already gone (idempotent success)
    if (response.status === 404 || response.status === 410) {
      return;
    }

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text());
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
        message: "Missing Google OAuth access token.",
      });
    }

    const now = options?.now ?? new Date();
    const channelId = `gcal_${connection.id}_${Date.now()}`;
    const secret = generateOpaqueSecret(24);
    // Google watch TTL max ~7 days; request 6 days
    const expirationMs = now.getTime() + 6 * 24 * 60 * 60_000;
    const calendarId = encodeURIComponent(connection.externalCalendarId ?? "primary");

    const response = await this.request(
      `${GOOGLE_API_BASE}/calendars/${calendarId}/events/watch`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${connection.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: channelId,
          type: "web_hook",
          address: webhookUrl,
          token: secret,
          expiration: String(expirationMs),
        }),
      },
    );

    if (!response.ok) {
      throw classifyGoogleError(response.status, await response.text());
    }

    const data = (await response.json()) as {
      id: string;
      resourceId?: string;
      expiration?: string;
    };

    return {
      channelId: data.id,
      resourceId: data.resourceId ?? null,
      secret,
      expiresAt: data.expiration ? new Date(Number(data.expiration)) : new Date(expirationMs),
    };
  }

  async renewWebhook(
    connection: DecryptedCalendarConnection,
    webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState> {
    // Google channels cannot be patched in place; create a fresh watch channel
    return this.registerWebhook(connection, webhookUrl, options);
  }

  verifyWebhookRequest(
    headers: Headers,
    _rawBody: string,
    connection: DecryptedCalendarConnection,
  ): boolean {
    const channelId = headers.get("x-goog-channel-id");
    const token = headers.get("x-goog-channel-token");
    if (!channelId || !token || !connection.webhookChannelId || !connection.webhookSecret) {
      return false;
    }
    const resourceId = headers.get("x-goog-resource-id");
    if (resourceId && connection.webhookResourceId) {
      if (!timingSafeEqualString(resourceId, connection.webhookResourceId)) {
        return false;
      }
    }
    return (
      timingSafeEqualString(channelId, connection.webhookChannelId) &&
      timingSafeEqualString(token, connection.webhookSecret)
    );
  }
}
