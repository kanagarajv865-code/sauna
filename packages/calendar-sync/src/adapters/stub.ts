import crypto from "node:crypto";
import {
  type CalendarAccessMode,
  type CalendarProviderAdapter,
  type CalendarProviderType,
  type DecryptedCalendarConnection,
  type ExternalCalendarSummary,
  type InboundSyncResult,
  type OAuthTokenSet,
  type OutboundBookingPayload,
  type WebhookSubscriptionState,
} from "../types";

/**
 * Deterministic sandbox/stub adapter used when `CALENDAR_PROVIDER_MODE=stub`
 * (local development & zero-cost CI without real Google/Microsoft OAuth credentials).
 */
export class StubCalendarAdapter implements CalendarProviderAdapter {
  public readonly provider: CalendarProviderType;
  public readonly accessMode: CalendarAccessMode;

  constructor(provider: CalendarProviderType) {
    this.provider = provider;
    this.accessMode = provider === "ICAL" ? "READ_ONLY" : "READ_WRITE";
  }

  getAuthorizationUrl(params: { state: string; redirectUri: string }): string {
    const url = new URL(params.redirectUri);
    url.searchParams.set("code", `stub_code_${this.provider.toLowerCase()}`);
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  async exchangeCode(code: string): Promise<OAuthTokenSet> {
    return {
      accessToken: `stub_access_${code}`,
      refreshToken: `stub_refresh_${code}`,
      expiresAt: new Date(Date.now() + 3600_000),
      accountEmail: `partner-sandbox@${this.provider.toLowerCase()}.eigensauna.local`,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokenSet> {
    return {
      accessToken: `stub_refreshed_${Date.now()}`,
      refreshToken,
      expiresAt: new Date(Date.now() + 3600_000),
    };
  }

  async listCalendars(): Promise<readonly ExternalCalendarSummary[]> {
    return [
      {
        externalCalendarId: `stub-primary-${this.provider.toLowerCase()}`,
        name: `EigenSauna Sandbox (${this.provider})`,
        isPrimary: true,
        accessRole: this.accessMode === "READ_WRITE" ? "writer" : "reader",
      },
    ];
  }

  async pullChanges(connection: DecryptedCalendarConnection): Promise<InboundSyncResult> {
    return {
      events: [],
      nextCursor: connection.syncCursor ?? `stub_cursor_${Date.now()}`,
      isFullSnapshot: false,
    };
  }

  async fullReconcile(): Promise<InboundSyncResult> {
    return {
      events: [],
      nextCursor: `stub_cursor_${Date.now()}`,
      isFullSnapshot: true,
    };
  }

  async createEvent(
    _connection: DecryptedCalendarConnection,
    booking: OutboundBookingPayload,
  ): Promise<{ externalEventId: string; etag?: string | null }> {
    return {
      externalEventId: `stub_evt_${this.provider.toLowerCase()}_${booking.bookingId}`,
      etag: `"stub-${crypto.createHash("sha1").update(booking.bookingId).digest("hex").slice(0, 8)}"`,
    };
  }

  async updateEvent(
    _connection: DecryptedCalendarConnection,
    _externalEventId: string,
    booking: OutboundBookingPayload,
  ): Promise<{ etag?: string | null }> {
    return {
      etag: `"stub-upd-${booking.guestStartUtc.getTime()}"`,
    };
  }

  async deleteEvent(): Promise<void> {
    return;
  }

  async registerWebhook(
    connection: DecryptedCalendarConnection,
    _webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState> {
    const now = options?.now ?? new Date();
    return {
      channelId: `stub_wh_${connection.id}`,
      resourceId: `stub_res_${connection.id}`,
      secret: `stub_secret_${connection.id}`,
      expiresAt: new Date(now.getTime() + 2 * 24 * 60 * 60_000),
    };
  }

  async renewWebhook(
    connection: DecryptedCalendarConnection,
    webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState> {
    return this.registerWebhook(connection, webhookUrl, options);
  }

  verifyWebhookRequest(): boolean {
    return true;
  }
}
