import { ApiError } from "@privesauna/shared";
import { parseIcalFeed } from "../ical";
import { safeFetchExternalUrl, type DnsLookupFn } from "../ssrf";
import {
  CalendarProviderError,
  type CalendarProviderAdapter,
  type DecryptedCalendarConnection,
  type InboundSyncResult,
} from "../types";

export interface IcalCalendarAdapterOptions {
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

export class IcalCalendarAdapter implements CalendarProviderAdapter {
  public readonly provider = "ICAL" as const;
  public readonly accessMode = "READ_ONLY" as const;
  private readonly options: IcalCalendarAdapterOptions;

  constructor(options: IcalCalendarAdapterOptions = {}) {
    this.options = options;
  }

  async pullChanges(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult> {
    return this.fetchAndParse(connection, {
      useConditionalHeaders: true,
      ...(options?.now ? { now: options.now } : {}),
    });
  }

  async fullReconcile(
    connection: DecryptedCalendarConnection,
    options?: { now?: Date },
  ): Promise<InboundSyncResult> {
    return this.fetchAndParse(connection, {
      useConditionalHeaders: false,
      ...(options?.now ? { now: options.now } : {}),
    });
  }

  private async fetchAndParse(
    connection: DecryptedCalendarConnection,
    params: { useConditionalHeaders: boolean; now?: Date },
  ): Promise<InboundSyncResult> {
    if (!connection.icalUrl) {
      throw new CalendarProviderError({
        code: "CALENDAR_NOT_FOUND",
        message: "Geen iCal feed URL geconfigureerd voor deze koppeling.",
      });
    }

    const headers: Record<string, string> = {};
    if (params.useConditionalHeaders) {
      if (connection.icalEtag) {
        headers["If-None-Match"] = connection.icalEtag;
      }
      if (connection.icalLastModified) {
        headers["If-Modified-Since"] = connection.icalLastModified;
      }
    }

    let response;
    try {
      response = await safeFetchExternalUrl(connection.icalUrl, {
        headers,
        ...(this.options.dnsLookup ? { dnsLookup: this.options.dnsLookup } : {}),
        ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {}),
        ...(this.options.timeoutMs !== undefined ? { timeoutMs: this.options.timeoutMs } : {}),
        ...(this.options.maxBytes !== undefined ? { maxBytes: this.options.maxBytes } : {}),
      });
    } catch (error) {
      if (error instanceof ApiError && error.code.startsWith("SSRF_")) {
        throw new CalendarProviderError({
          code: "SSRF_BLOCKED",
          httpStatus: error.statusCode,
          message: error.message,
        });
      }
      throw new CalendarProviderError({
        code: "UPSTREAM_UNAVAILABLE",
        httpStatus: error instanceof ApiError ? error.statusCode : null,
        message:
          error instanceof ApiError
            ? error.message
            : "Kon iCal-feed niet ophalen door een netwerkfout.",
      });
    }

    if (response.status === 304) {
      return {
        events: [],
        isFullSnapshot: false,
        notModified: true,
        icalEtag: response.etag ?? connection.icalEtag,
        icalLastModified: response.lastModified ?? connection.icalLastModified,
      };
    }

    if (response.status === 401 || response.status === 403) {
      throw new CalendarProviderError({
        code: "AUTH_REVOKED",
        httpStatus: response.status,
        message: `iCal-feed weigerde toegang (${response.status}).`,
      });
    }

    if (response.status === 404 || response.status === 410) {
      throw new CalendarProviderError({
        code: "CALENDAR_NOT_FOUND",
        httpStatus: response.status,
        message: `iCal-feed niet gevonden (${response.status}).`,
      });
    }

    if (response.status === 429) {
      throw new CalendarProviderError({
        code: "RATE_LIMITED",
        httpStatus: 429,
        message: "iCal-feed server gaf 429 Too Many Requests.",
      });
    }

    if (response.status < 200 || response.status >= 300) {
      throw new CalendarProviderError({
        code: "UPSTREAM_UNAVAILABLE",
        httpStatus: response.status,
        message: `Onverwachte HTTP-status ${response.status} bij iCal-feed.`,
      });
    }

    if (!response.body.includes("BEGIN:VCALENDAR")) {
      throw new CalendarProviderError({
        code: "INVALID_RESPONSE",
        httpStatus: response.status,
        message: "iCal-feed bevat geen geldige VCALENDAR-header.",
      });
    }

    const now = params.now ?? new Date();
    const parsed = parseIcalFeed(response.body, {
      windowStartUtc: new Date(now.getTime() - 24 * 60 * 60_000),
      windowEndUtc: new Date(now.getTime() + 180 * 24 * 60 * 60_000),
      defaultTimezone: connection.timezone,
    });

    return {
      events: parsed.map((ev) => ({
        externalEventId: ev.externalEventId,
        title: ev.summary,
        startUtc: ev.startUtc,
        endUtc: ev.endUtc,
        isBusy: ev.isBusy,
        isDeleted: ev.isCancelled,
        linkedBookingId: ev.linkedBookingId,
      })),
      isFullSnapshot: true,
      icalEtag: response.etag,
      icalLastModified: response.lastModified,
    };
  }
}
