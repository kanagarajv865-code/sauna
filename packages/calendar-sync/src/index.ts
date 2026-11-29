export {
  CalendarProviderError,
  type CalendarAccessMode,
  type CalendarHealthStatus,
  type CalendarProviderAdapter,
  type CalendarProviderErrorCode,
  type CalendarProviderType,
  type DecryptedCalendarConnection,
  type ExternalCalendarSummary,
  type InboundSyncResult,
  type NormalizedExternalEvent,
  type OAuthTokenSet,
  type OutboundBookingPayload,
  type WebhookSubscriptionState,
} from "./types";

export {
  decryptSecret,
  encryptSecret,
  generateOpaqueSecret,
  hashOpaqueToken,
  resolveVaultKey,
  signOAuthState,
  timingSafeEqualString,
  verifyOAuthState,
} from "./crypto";

export {
  createPinnedDnsLookup,
  ICAL_DEFAULT_TIMEOUT_MS,
  ICAL_MAX_BYTES,
  ICAL_MAX_REDIRECTS,
  isPrivateOrReservedIp,
  safeFetchExternalUrl,
  validateExternalCalendarUrl,
  type DnsLookupFn,
  type NodeLookupCallback,
  type NodeLookupFn,
  type SafeFetchResult,
  type ValidatedExternalUrl,
} from "./ssrf";

export {
  generateOutboundIcalFeed,
  parseIcalFeed,
  type ParsedIcalEvent,
} from "./ical";

export {
  GoogleCalendarAdapter,
  type GoogleCalendarAdapterOptions,
} from "./adapters/google";

export {
  MicrosoftGraphAdapter,
  MS_SUBSCRIPTION_TTL_MINS,
  type MicrosoftGraphAdapterOptions,
} from "./adapters/microsoft";

export {
  IcalCalendarAdapter,
  type IcalCalendarAdapterOptions,
} from "./adapters/ical";

export { StubCalendarAdapter } from "./adapters/stub";

export {
  createCalendarAdapter,
  decryptCalendarConnection,
  ensureFreshAccessToken,
  evaluateStaleConnections,
  renewExpiringWebhooks,
  syncInboundConnection,
  type AdapterFactory,
  type InboundSyncSummary,
} from "./sync-engine";

export {
  DEFAULT_STALE_OUTBOX_PROCESSING_MS,
  OUTBOX_BACKOFF_SECONDS,
  processCalendarOutboxJob,
  replayDeadLetterOutboxJob,
  sweepPendingCalendarOutbox,
  type ProcessOutboxJobResult,
} from "./outbox";

export {
  connectIcalCalendar,
  connectOAuthCalendar,
  disconnectCalendarConnection,
  resolveBookingConflict,
  rotateSuiteOutboundIcalToken,
} from "./connections";
