import { ApiError, type AppEnv } from "@privesauna/shared";

/**
 * Phase 2 Foundation Skeleton for @privesauna/calendar-sync.
 * Google Calendar, Microsoft Graph, and SSRF-hardened iCal adapters
 * are implemented in Phase 4.
 */
export type CalendarProviderType = "GOOGLE" | "MICROSOFT" | "ICAL";
export type CalendarAccessMode = "READ_WRITE" | "READ_ONLY";
export type CalendarHealthStatus = "HEALTHY" | "DEGRADED" | "STALE" | "DISCONNECTED";

export interface ExternalBusyWindow {
  externalEventId: string;
  startUtc: string;
  endUtc: string;
  isBusy: boolean;
}

export interface CalendarProviderAdapter {
  readonly provider: CalendarProviderType;
  readonly accessMode: CalendarAccessMode;
  pullDelta(input: {
    connectionId: string;
    cursor?: string;
  }): Promise<{
    events: readonly ExternalBusyWindow[];
    nextCursor?: string;
  }>;
  pushBookingEvent?(input: {
    connectionId: string;
    bookingId: string;
    startUtc: string;
    endUtc: string;
  }): Promise<{ externalEventId: string }>;
}

export class StubCalendarAdapter implements CalendarProviderAdapter {
  public readonly provider: CalendarProviderType;
  public readonly accessMode: CalendarAccessMode;

  constructor(provider: CalendarProviderType) {
    this.provider = provider;
    this.accessMode = provider === "ICAL" ? "READ_ONLY" : "READ_WRITE";
  }

  async pullDelta(): Promise<{ events: readonly ExternalBusyWindow[] }> {
    return { events: [] };
  }
}

export function createCalendarAdapter(
  provider: CalendarProviderType,
  env: Pick<AppEnv, "CALENDAR_PROVIDER_MODE">,
): CalendarProviderAdapter {
  if (env.CALENDAR_PROVIDER_MODE === "stub") {
    return new StubCalendarAdapter(provider);
  }
  throw new ApiError(
    501,
    "NOT_IMPLEMENTED",
    `Live ${provider} calendar adapter is scheduled for Phase 4.`,
  );
}
