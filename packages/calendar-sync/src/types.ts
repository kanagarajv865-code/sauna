import type {
  CalendarAccessMode,
  CalendarHealthStatus,
  CalendarProvider,
} from "@privesauna/db";

export type CalendarProviderType = CalendarProvider;
export type { CalendarAccessMode, CalendarHealthStatus };

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  accountEmail?: string | null;
}

export interface ExternalCalendarSummary {
  externalCalendarId: string;
  name: string;
  isPrimary: boolean;
  accessRole?: string;
}

export interface NormalizedExternalEvent {
  externalEventId: string;
  etag?: string | null;
  title?: string | null;
  startUtc: Date;
  endUtc: Date;
  isBusy: boolean;
  isDeleted: boolean;
  linkedBookingId?: string | null;
  rawPayload?: Record<string, unknown>;
}

export interface InboundSyncResult {
  events: readonly NormalizedExternalEvent[];
  nextCursor?: string | null;
  isFullSnapshot: boolean;
  notModified?: boolean;
  icalEtag?: string | null;
  icalLastModified?: string | null;
}

export interface OutboundBookingPayload {
  bookingId: string;
  bookingNumber: string;
  suiteName: string;
  locationName: string;
  customerFirstName: string;
  guestCount: number;
  durationMins: number;
  guestStartUtc: Date;
  guestEndUtc: Date;
  dashboardUrl: string;
  environment?: string;
}

export interface WebhookSubscriptionState {
  channelId: string;
  resourceId?: string | null;
  secret: string;
  expiresAt: Date;
}

export interface DecryptedCalendarConnection {
  id: string;
  partnerOrgId: string;
  suiteId: string;
  provider: CalendarProviderType;
  accessMode: CalendarAccessMode;
  externalCalendarId: string | null;
  externalCalendarName: string | null;
  icalUrl: string | null;
  icalEtag: string | null;
  icalLastModified: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  syncCursor: string | null;
  webhookChannelId: string | null;
  webhookResourceId: string | null;
  webhookSecret: string | null;
  webhookExpiresAt: Date | null;
  applyBuffersToExternal: boolean;
  timezone: string;
}

export type CalendarProviderErrorCode =
  | "AUTH_REVOKED"
  | "CALENDAR_NOT_FOUND"
  | "EVENT_NOT_FOUND"
  | "SYNC_TOKEN_EXPIRED"
  | "RATE_LIMITED"
  | "UPSTREAM_UNAVAILABLE"
  | "SSRF_BLOCKED"
  | "INVALID_RESPONSE";

export class CalendarProviderError extends Error {
  public readonly code: CalendarProviderErrorCode;
  public readonly httpStatus: number | null;
  public readonly isAuthOrGoneError: boolean;
  public readonly isSyncTokenExpired: boolean;
  public readonly isRetryable: boolean;

  constructor(input: {
    code: CalendarProviderErrorCode;
    message: string;
    httpStatus?: number | null;
  }) {
    super(input.message);
    this.name = "CalendarProviderError";
    this.code = input.code;
    this.httpStatus = input.httpStatus ?? null;
    this.isAuthOrGoneError =
      input.code === "AUTH_REVOKED" || input.code === "CALENDAR_NOT_FOUND";
    this.isSyncTokenExpired = input.code === "SYNC_TOKEN_EXPIRED";
    this.isRetryable =
      input.code === "RATE_LIMITED" || input.code === "UPSTREAM_UNAVAILABLE";
  }
}

export interface CalendarProviderAdapter {
  readonly provider: CalendarProviderType;
  readonly accessMode: CalendarAccessMode;

  getAuthorizationUrl?(params: { state: string; redirectUri: string }): string;
  exchangeCode?(code: string, redirectUri: string): Promise<OAuthTokenSet>;
  refreshAccessToken?(refreshToken: string): Promise<OAuthTokenSet>;
  listCalendars?(tokens: OAuthTokenSet): Promise<readonly ExternalCalendarSummary[]>;

  pullChanges(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult>;
  fullReconcile(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult>;

  // Present only on READ_WRITE adapters (Google, Microsoft)
  createEvent?(
    connection: DecryptedCalendarConnection,
    booking: OutboundBookingPayload,
  ): Promise<{ externalEventId: string; etag?: string | null }>;
  updateEvent?(
    connection: DecryptedCalendarConnection,
    externalEventId: string,
    booking: OutboundBookingPayload,
  ): Promise<{ etag?: string | null }>;
  deleteEvent?(
    connection: DecryptedCalendarConnection,
    externalEventId: string,
  ): Promise<void>;

  registerWebhook?(
    connection: DecryptedCalendarConnection,
    webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState>;
  renewWebhook?(
    connection: DecryptedCalendarConnection,
    webhookUrl: string,
    options?: { now?: Date },
  ): Promise<WebhookSubscriptionState>;
  verifyWebhookRequest?(
    headers: Headers,
    rawBody: string,
    connection: DecryptedCalendarConnection,
  ): boolean;
}
