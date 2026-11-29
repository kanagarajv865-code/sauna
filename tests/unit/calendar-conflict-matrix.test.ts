import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { evaluateCalendarHealth } from "@privesauna/booking-engine";
import {
  CalendarProviderError,
  collectAffectedLocalDates,
  encryptSecret,
  extractEigenSaunaBookingIdFromUid,
  GoogleCalendarAdapter,
  IcalCalendarAdapter,
  isPrivateOrReservedIp,
  MicrosoftGraphAdapter,
  parseIcalFeed,
  planExternalBusyAllocations,
  processCalendarOutboxJob,
  resolveCalendarTimezone,
  subtractHalfOpenIntervals,
  syncInboundConnection,
  validateExternalCalendarUrl,
  type CalendarProviderAdapter,
  type DecryptedCalendarConnection,
  type ExternalBusyCandidate,
  type FixedAllocationRange,
} from "@privesauna/calendar-sync";
import type { PrismaClient } from "@privesauna/db";

const DEV_MASTER_KEY_HEX = crypto.randomBytes(32).toString("hex");

function makeConn(
  overrides: Partial<DecryptedCalendarConnection> = {},
): DecryptedCalendarConnection {
  return {
    id: "cal_matrix_1",
    partnerOrgId: "org_1",
    suiteId: "suite_1",
    provider: "GOOGLE",
    accessMode: "READ_WRITE",
    externalCalendarId: "cal_primary",
    externalCalendarName: "Nordic Suite",
    icalUrl: null,
    icalEtag: null,
    icalLastModified: null,
    accessToken: "token_initial",
    refreshToken: "refresh_initial",
    tokenExpiresAt: new Date(Date.now() + 3600_000),
    syncCursor: "cursor_v1",
    webhookChannelId: "chan_1",
    webhookResourceId: "res_1",
    webhookSecret: "secret_1",
    webhookExpiresAt: new Date(Date.now() + 86_400_000),
    applyBuffersToExternal: true,
    timezone: "Europe/Amsterdam",
    ...overrides,
  };
}

describe("Conflict Matrix Planner — Pairwise-Disjoint GiST Projection & Multi-Collision Detection", () => {
  it("subtracts half-open intervals cleanly across multiple blockers", () => {
    const start = Date.parse("2026-07-10T08:00:00Z");
    const end = Date.parse("2026-07-10T18:00:00Z");
    const res = subtractHalfOpenIntervals(start, end, [
      [Date.parse("2026-07-10T10:00:00Z"), Date.parse("2026-07-10T12:00:00Z")],
      [Date.parse("2026-07-10T14:00:00Z"), Date.parse("2026-07-10T15:30:00Z")],
    ]);
    expect(res.map(([s, e]) => [new Date(s).toISOString(), new Date(e).toISOString()])).toEqual([
      ["2026-07-10T08:00:00.000Z", "2026-07-10T10:00:00.000Z"],
      ["2026-07-10T12:00:00.000Z", "2026-07-10T14:00:00.000Z"],
      ["2026-07-10T15:30:00.000Z", "2026-07-10T18:00:00.000Z"],
    ]);
  });

  it("handles overlapping external events & back-to-back buffer collisions without false booking conflicts", () => {
    // Two back-to-back external events (10:00-12:00 and 12:00-14:00) with 30m cleaning buffer
    // PLUS an overlapping all-day external event from a second calendar connection.
    const externals: ExternalBusyCandidate[] = [
      {
        eventRowId: "row_allday",
        externalEventId: "ext_allday",
        connectionId: "conn_ical",
        title: "All day closed",
        guestStartUtc: new Date("2026-07-10T00:00:00Z"),
        guestEndUtc: new Date("2026-07-11T00:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T00:00:00Z"),
        effectiveEndUtc: new Date("2026-07-11T00:00:00Z"),
      },
      {
        eventRowId: "row_a",
        externalEventId: "ext_a",
        connectionId: "conn_google",
        title: "Google block A",
        guestStartUtc: new Date("2026-07-10T10:00:00Z"),
        guestEndUtc: new Date("2026-07-10T12:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T10:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T12:30:00Z"),
      },
      {
        eventRowId: "row_b",
        externalEventId: "ext_b",
        connectionId: "conn_ms",
        title: "Microsoft block B",
        guestStartUtc: new Date("2026-07-10T12:00:00Z"),
        guestEndUtc: new Date("2026-07-10T14:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T12:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T14:30:00Z"),
      },
    ];

    const plan = planExternalBusyAllocations(externals, []);

    // Zero confirmed booking overlaps!
    expect(plan.bookingOverlaps).toHaveLength(0);
    expect(plan.conflictingEventRowIds.size).toBe(0);

    // Every emitted allocation is pairwise-disjoint and satisfies chk_occupied_covers_guest
    const sorted = [...plan.allocations].sort(
      (a, b) => a.effectiveStartUtc.getTime() - b.effectiveStartUtc.getTime(),
    );
    expect(sorted.length).toBeGreaterThan(0);
    for (let i = 0; i < sorted.length; i++) {
      const seg = sorted[i]!;
      expect(seg.effectiveStartUtc.getTime()).toBeLessThanOrEqual(seg.guestStartUtc.getTime());
      expect(seg.guestStartUtc.getTime()).toBeLessThan(seg.guestEndUtc.getTime());
      expect(seg.guestEndUtc.getTime()).toBeLessThanOrEqual(seg.effectiveEndUtc.getTime());
      if (i > 0) {
        expect(sorted[i - 1]!.effectiveEndUtc.getTime()).toBeLessThanOrEqual(
          seg.effectiveStartUtc.getTime(),
        );
      }
    }

    // Union covers the entire [00:00Z, 24:00Z) day without gaps
    expect(sorted[0]!.effectiveStartUtc.toISOString()).toBe("2026-07-10T00:00:00.000Z");
    expect(sorted.at(-1)!.effectiveEndUtc.toISOString()).toBe("2026-07-11T00:00:00.000Z");
  });

  it("handles back-to-back external events whose 30m buffers overlap, preserving full 10:00-14:30 coverage", () => {
    const externals: ExternalBusyCandidate[] = [
      {
        eventRowId: "row_1",
        externalEventId: "ext_1",
        connectionId: "conn_google",
        title: "Event 1",
        guestStartUtc: new Date("2026-07-10T10:00:00Z"),
        guestEndUtc: new Date("2026-07-10T12:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T10:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T12:30:00Z"),
      },
      {
        eventRowId: "row_2",
        externalEventId: "ext_2",
        connectionId: "conn_google",
        title: "Event 2",
        guestStartUtc: new Date("2026-07-10T12:00:00Z"),
        guestEndUtc: new Date("2026-07-10T14:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T12:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T14:30:00Z"),
      },
    ];

    const plan = planExternalBusyAllocations(externals, []);
    expect(plan.bookingOverlaps).toHaveLength(0);
    expect(plan.allocations).toHaveLength(2);
    expect(plan.allocations[0]!.effectiveStartUtc.toISOString()).toBe("2026-07-10T10:00:00.000Z");
    expect(plan.allocations[0]!.effectiveEndUtc.toISOString()).toBe("2026-07-10T12:30:00.000Z");
    expect(plan.allocations[1]!.effectiveStartUtc.toISOString()).toBe("2026-07-10T12:30:00.000Z");
    expect(plan.allocations[1]!.effectiveEndUtc.toISOString()).toBe("2026-07-10T14:30:00.000Z");
  });

  it("does NOT raise a booking conflict when external event overlaps a MANUAL_BLOCK and blocks largest uncovered remainder", () => {
    const fixed: FixedAllocationRange[] = [
      {
        allocationId: "alloc_manual",
        kind: "MANUAL_BLOCK",
        bookingId: null,
        effectiveStartUtc: new Date("2026-07-10T10:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T12:00:00Z"),
      },
    ];
    const externals: ExternalBusyCandidate[] = [
      {
        eventRowId: "row_ext_1",
        externalEventId: "ext_1",
        connectionId: "conn_1",
        title: "Maintenance",
        guestStartUtc: new Date("2026-07-10T09:00:00Z"),
        guestEndUtc: new Date("2026-07-10T15:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T09:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T15:00:00Z"),
      },
    ];

    const plan = planExternalBusyAllocations(externals, fixed);
    expect(plan.bookingOverlaps).toHaveLength(0);
    expect(plan.conflictingEventRowIds.size).toBe(0);
    // Single UNIQUE external_event_id row picks the largest uncovered segment: [12:00, 15:00) (3h > 1h)
    expect(plan.allocations).toHaveLength(1);
    expect(plan.allocations[0]!.effectiveStartUtc.toISOString()).toBe("2026-07-10T12:00:00.000Z");
    expect(plan.allocations[0]!.effectiveEndUtc.toISOString()).toBe("2026-07-10T15:00:00.000Z");
  });

  it("reports EVERY colliding confirmed BOOKING and still blocks the largest uncovered gap", () => {
    const fixed: FixedAllocationRange[] = [
      {
        allocationId: "alloc_bk1",
        kind: "BOOKING",
        bookingId: "bk_1",
        effectiveStartUtc: new Date("2026-07-10T10:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T12:30:00Z"),
      },
      {
        allocationId: "alloc_bk2",
        kind: "BOOKING",
        bookingId: "bk_2",
        effectiveStartUtc: new Date("2026-07-10T15:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T17:30:00Z"),
      },
    ];
    const externals: ExternalBusyCandidate[] = [
      {
        eventRowId: "row_full_day",
        externalEventId: "ext_full_day",
        connectionId: "conn_google",
        title: "Full day external block",
        guestStartUtc: new Date("2026-07-10T08:00:00Z"),
        guestEndUtc: new Date("2026-07-10T21:00:00Z"),
        effectiveStartUtc: new Date("2026-07-10T08:00:00Z"),
        effectiveEndUtc: new Date("2026-07-10T21:00:00Z"),
      },
    ];

    const plan = planExternalBusyAllocations(externals, fixed);

    // Both bk_1 AND bk_2 must be reported!
    expect(plan.bookingOverlaps).toHaveLength(1);
    expect([...plan.bookingOverlaps[0]!.collidingBookingIds].sort()).toEqual(["bk_1", "bk_2"]);
    expect(plan.conflictingEventRowIds.has("row_full_day")).toBe(true);

    // Largest uncovered gap [17:30, 21:00) (3.5h) is allocated cleanly without colliding with bk_1 or bk_2
    expect(plan.allocations).toHaveLength(1);
    expect(plan.allocations[0]!.effectiveStartUtc.toISOString()).toBe("2026-07-10T17:30:00.000Z");
    expect(plan.allocations[0]!.effectiveEndUtc.toISOString()).toBe("2026-07-10T21:00:00.000Z");
  });

  it("collects every intermediate local date for multi-day blocks without spilling past exclusive midnight", () => {
    const dates = new Set<string>();
    const now = new Date("2026-07-01T12:00:00Z");
    // 2026-07-10 00:00 CEST (2026-07-09T22:00Z) to 2026-07-13 00:00 CEST (2026-07-12T22:00Z)
    collectAffectedLocalDates(
      new Date("2026-07-09T22:00:00Z"),
      new Date("2026-07-12T22:00:00Z"),
      "Europe/Amsterdam",
      dates,
      now,
    );
    expect([...dates].sort()).toEqual(["2026-07-10", "2026-07-11", "2026-07-12"]);
  });
});

describe("Calendar Health Fail-Closed Gate — DEGRADED vs STALE vs DISCONNECTED", () => {
  const now = new Date("2026-05-01T12:00:00Z");

  it("keeps fresh DEGRADED connections bookable during transient blips, fails closed when stale or DISCONNECTED", () => {
    expect(
      evaluateCalendarHealth(
        [
          {
            id: "c_deg_fresh",
            healthStatus: "DEGRADED",
            lastSyncedAt: new Date("2026-05-01T11:50:00Z"), // 10m ago (< 30m threshold)
          },
        ],
        30,
        now,
      ).healthy,
    ).toBe(true);

    expect(
      evaluateCalendarHealth(
        [
          {
            id: "c_deg_stale",
            healthStatus: "DEGRADED",
            lastSyncedAt: new Date("2026-05-01T11:25:00Z"), // 35m ago (> 30m threshold)
          },
        ],
        30,
        now,
      ).healthy,
    ).toBe(false);

    expect(
      evaluateCalendarHealth(
        [
          {
            id: "c_disc",
            healthStatus: "DISCONNECTED",
            lastSyncedAt: now,
          },
        ],
        30,
        now,
      ).healthy,
    ).toBe(false);
  });
});

describe("Google Calendar Adapter — Error Classification, Timezones, Declined Invites & Echoes", () => {
  it("classifies OAuth 400 invalid_grant as AUTH_REVOKED, 403 rateLimitExceeded as RATE_LIMITED, and 404 updateEvent as EVENT_NOT_FOUND", async () => {
    const adapterInvalidGrant = new GoogleCalendarAdapter({
      clientId: "cid",
      clientSecret: "csec",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: "invalid_grant", error_description: "Token has been revoked" }),
          { status: 400 },
        ),
    });
    await expect(adapterInvalidGrant.refreshAccessToken("revoked_rt")).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof CalendarProviderError &&
        e.code === "AUTH_REVOKED" &&
        e.isAuthOrGoneError,
    );

    const adapterRateLimited = new GoogleCalendarAdapter({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 403,
              errors: [{ reason: "userRateLimitExceeded" }],
            },
          }),
          { status: 403 },
        ),
    });
    await expect(adapterRateLimited.pullChanges(makeConn())).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof CalendarProviderError &&
        e.code === "RATE_LIMITED" &&
        !e.isAuthOrGoneError &&
        e.isRetryable,
    );

    const adapter404Update = new GoogleCalendarAdapter({
      fetchImpl: async () => new Response("Not Found", { status: 404 }),
    });
    await expect(
      adapter404Update.updateEvent(makeConn(), "ev_deleted", {
        bookingId: "bk_1",
        bookingNumber: "ES-1",
        suiteName: "Suite",
        locationName: "Loc",
        customerFirstName: "Eva",
        guestCount: 2,
        durationMins: 120,
        guestStartUtc: new Date("2026-07-10T10:00:00Z"),
        guestEndUtc: new Date("2026-07-10T12:00:00Z"),
        dashboardUrl: "https://eigensauna.nl",
      }),
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof CalendarProviderError &&
        e.code === "EVENT_NOT_FOUND" &&
        !e.isAuthOrGoneError,
    );
  });

  it("parses offset-less dateTime with event timeZone, ignores self-declined invites, detects iCalUID echoes, and verifies resourceId", async () => {
    const adapter = new GoogleCalendarAdapter({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                id: "g_tz",
                status: "confirmed",
                summary: "Zonder offset in CEST",
                start: { dateTime: "2026-07-10T14:00:00", timeZone: "Europe/Amsterdam" },
                end: { dateTime: "2026-07-10T16:00:00", timeZone: "Europe/Amsterdam" },
              },
              {
                id: "g_declined",
                status: "confirmed",
                summary: "Afgewezen uitnodiging",
                start: { dateTime: "2026-07-10T17:00:00Z" },
                end: { dateTime: "2026-07-10T18:00:00Z" },
                attendees: [{ self: true, responseStatus: "declined" }],
              },
              {
                id: "g_ical_echo",
                iCalUID: "eigensauna-booking-bk_42@eigensauna.nl",
                status: "confirmed",
                summary: "Imported feed echo",
                start: { dateTime: "2026-07-10T19:00:00Z" },
                end: { dateTime: "2026-07-10T21:00:00Z" },
              },
            ],
            nextSyncToken: "tok_2",
          }),
          { status: 200 },
        ),
    });

    const res = await adapter.pullChanges(makeConn());
    expect(res.events).toHaveLength(3);
    expect(res.events[0]?.startUtc.toISOString()).toBe("2026-07-10T12:00:00.000Z"); // 14:00 CEST
    expect(res.events[1]?.isBusy).toBe(false);
    expect(res.events[2]?.linkedBookingId).toBe("bk_42");

    const conn = makeConn({
      webhookChannelId: "chan_1",
      webhookResourceId: "res_expected",
      webhookSecret: "sec_1",
    });
    expect(
      adapter.verifyWebhookRequest(
        new Headers({
          "x-goog-channel-id": "chan_1",
          "x-goog-channel-token": "sec_1",
          "x-goog-resource-id": "res_wrong",
        }),
        "",
        conn,
      ),
    ).toBe(false);
  });
});

describe("Microsoft Graph Adapter — Windows Timezones, PATCH Scope, Delta Reset & Webhook Security", () => {
  it("maps Windows timezones (W. Europe Standard Time) accurately across CET/CEST", () => {
    expect(resolveCalendarTimezone("W. Europe Standard Time", "UTC")).toBe("Europe/Amsterdam");
    expect(resolveCalendarTimezone("Romance Standard Time", "UTC")).toBe("Europe/Paris");
    expect(resolveCalendarTimezone("GMT Standard Time", "UTC")).toBe("Europe/London");
    expect(resolveCalendarTimezone("/mozilla.org/20070129_1/Europe/Amsterdam", "UTC")).toBe(
      "Europe/Amsterdam",
    );
    expect(extractEigenSaunaBookingIdFromUid("eigensauna-booking-bk_99@eigensauna.nl")).toBe(
      "bk_99",
    );
  });

  it("parses Windows TZ events, ignores declined invites, omits immutable transactionId on PATCH, scopes delete/update to calendar, and rejects mixed webhook batches", async () => {
    let capturedPatchUrl = "";
    let capturedPatchBody: Record<string, unknown> | null = null;
    let capturedDeleteUrl = "";

    const adapter = new MicrosoftGraphAdapter({
      fetchImpl: async (url, init) => {
        const u = String(url);
        if (u.includes("/calendarView/delta")) {
          return new Response(
            JSON.stringify({
              value: [
                {
                  id: "ms_win_tz",
                  subject: "Windows TZ CEST",
                  showAs: "busy",
                  start: {
                    dateTime: "2026-07-10T14:00:00.0000000",
                    timeZone: "W. Europe Standard Time",
                  },
                  end: {
                    dateTime: "2026-07-10T16:00:00.0000000",
                    timeZone: "W. Europe Standard Time",
                  },
                },
                {
                  id: "ms_declined",
                  subject: "Declined meeting",
                  showAs: "busy",
                  responseStatus: { response: "declined" },
                  start: { dateTime: "2026-07-10T17:00:00", timeZone: "UTC" },
                  end: { dateTime: "2026-07-10T18:00:00", timeZone: "UTC" },
                },
                {
                  id: "ms_ical_echo",
                  subject: "Subscribed feed echo",
                  showAs: "busy",
                  iCalUId: "eigensauna-booking-bk_88@eigensauna.nl",
                  start: { dateTime: "2026-07-10T19:00:00", timeZone: "UTC" },
                  end: { dateTime: "2026-07-10T20:00:00", timeZone: "UTC" },
                },
              ],
              "@odata.deltaLink": "https://graph.microsoft.com/v1.0/delta?next=2",
            }),
            { status: 200 },
          );
        }
        if (init?.method === "PATCH") {
          capturedPatchUrl = u;
          capturedPatchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ id: "ms_ev_1", "@odata.etag": "W/2" }), {
            status: 200,
          });
        }
        if (init?.method === "DELETE") {
          capturedDeleteUrl = u;
          return new Response(null, { status: 204 });
        }
        return new Response("Not found", { status: 404 });
      },
    });

    const conn = makeConn({
      provider: "MICROSOFT",
      externalCalendarId: "cal_outlook_suite_a",
      syncCursor: "https://graph.microsoft.com/v1.0/stale-cursor",
    });

    // fullReconcile must ignore stale syncCursor and parse W. Europe Standard Time as Europe/Amsterdam (CEST = UTC+2)
    const snap = await adapter.fullReconcile(conn);
    expect(snap.events[0]?.startUtc.toISOString()).toBe("2026-07-10T12:00:00.000Z");
    expect(snap.events[0]?.endUtc.toISOString()).toBe("2026-07-10T14:00:00.000Z");
    expect(snap.events[1]?.isBusy).toBe(false);
    expect(snap.events[2]?.linkedBookingId).toBe("bk_88");

    // updateEvent must scope to /me/calendars/{id}/events/{ev} AND omit immutable transactionId
    await adapter.updateEvent(conn, "ms_ev_1", {
      bookingId: "bk_55",
      bookingNumber: "ES-55",
      suiteName: "Nordic",
      locationName: "Utrecht",
      customerFirstName: "Lotte",
      guestCount: 2,
      durationMins: 120,
      guestStartUtc: new Date("2026-07-11T10:00:00Z"),
      guestEndUtc: new Date("2026-07-11T12:00:00Z"),
      dashboardUrl: "https://eigensauna.nl",
    });
    expect(capturedPatchUrl).toContain("/me/calendars/cal_outlook_suite_a/events/ms_ev_1");
    expect(capturedPatchBody).not.toHaveProperty("transactionId");

    // deleteEvent must also scope to /me/calendars/{id}/events/{ev}
    await adapter.deleteEvent(conn, "ms_ev_1");
    expect(capturedDeleteUrl).toContain("/me/calendars/cal_outlook_suite_a/events/ms_ev_1");

    // Webhook batch containing one valid item and one forged clientState for the SAME subscription must be REJECTED
    const msConn = makeConn({
      provider: "MICROSOFT",
      webhookChannelId: "sub_9",
      webhookSecret: "good_secret",
    });
    expect(
      adapter.verifyWebhookRequest(
        new Headers(),
        JSON.stringify({
          value: [
            { subscriptionId: "sub_9", clientState: "good_secret" },
            { subscriptionId: "sub_9", clientState: "forged_secret" },
          ],
        }),
        msConn,
      ),
    ).toBe(false);
  });

  it("classifies case-insensitive SyncStateNotFound as SYNC_TOKEN_EXPIRED and 400 invalid_grant as AUTH_REVOKED", async () => {
    const adapterSyncExpired = new MicrosoftGraphAdapter({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: { code: "SyncStateNotFound", message: "Delta token expired" } }),
          { status: 410 },
        ),
    });
    await expect(
      adapterSyncExpired.pullChanges(
        makeConn({
          provider: "MICROSOFT",
          syncCursor: "https://graph.microsoft.com/v1.0/delta?old",
        }),
      ),
    ).rejects.toSatisfy(
      (e: unknown) => e instanceof CalendarProviderError && e.isSyncTokenExpired,
    );

    const adapterRevoked = new MicrosoftGraphAdapter({
      clientId: "cid",
      clientSecret: "csec",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: "invalid_grant", error_description: "AADSTS70008 expired" }),
          { status: 400 },
        ),
    });
    await expect(adapterRevoked.refreshAccessToken("bad_rt")).rejects.toSatisfy(
      (e: unknown) => e instanceof CalendarProviderError && e.code === "AUTH_REVOKED",
    );
  });
});

describe("iCal Parser & SSRF Hardening — Old RRULEs, DST All-Day, Windows TZIDs, Quoted Params & IPv6", () => {
  it("fast-forwards old multi-year RRULEs into the current window, supports YEARLY/positional MONTHLY, EXDATE;VALUE=DATE, DST all-day, Windows TZIDs & quoted params", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "X-WR-TIMEZONE:Europe/Amsterdam",
      // Daily cleaning rule started 3 years ago (2023) without COUNT — would exceed 500 cap without fast-forward
      "BEGIN:VEVENT",
      "UID:old-daily-rule",
      'SUMMARY;ALTREP="https://example.com:8443/x;y":Dagelijks onderhoud',
      'DTSTART;TZID="W. Europe Standard Time":20230101T080000',
      'DTEND;TZID="W. Europe Standard Time":20230101T090000',
      "RRULE:FREQ=DAILY",
      "EXDATE;VALUE=DATE:20260711",
      "END:VEVENT",
      // Positional MONTHLY (first Monday) started 2024
      "BEGIN:VEVENT",
      "UID:monthly-first-monday",
      "SUMMARY:Maandelijkse inspectie",
      "DTSTART;TZID=Europe/Amsterdam:20240101T100000",
      "DTEND;TZID=Europe/Amsterdam:20240101T110000",
      "RRULE:FREQ=MONTHLY;BYDAY=1MO",
      "END:VEVENT",
      // Recurring all-day event spanning Europe/Amsterdam spring-forward (2026-03-29 = 23h day)
      "BEGIN:VEVENT",
      "UID:allday-dst",
      "SUMMARY:Sluitingsdag",
      'DTSTART;VALUE=DATE;TZID="W. Europe Standard Time":20260328',
      'DTEND;VALUE=DATE;TZID="W. Europe Standard Time":20260329',
      "RRULE:FREQ=DAILY;COUNT=3",
      "END:VEVENT",
      // Cancelled RECURRENCE-ID override without DTSTART or DTEND
      "BEGIN:VEVENT",
      "UID:old-daily-rule",
      "RECURRENCE-ID;TZID=Europe/Amsterdam:20260712T080000",
      "STATUS:CANCELLED",
      "END:VEVENT",
      // Outbound feed echo detected by UID even without X-EIGENSAUNA-BOOKING-ID
      "BEGIN:VEVENT",
      "UID:eigensauna-booking-bk_77@eigensauna.nl",
      "SUMMARY:EigenSauna boeking",
      "DTSTART:20260710T140000Z",
      "DTEND:20260710T160000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const summerEvents = parseIcalFeed(ics, {
      windowStartUtc: new Date("2026-07-01T00:00:00Z"),
      windowEndUtc: new Date("2026-07-14T00:00:00Z"),
      defaultTimezone: "UTC", // X-WR-TIMEZONE should override to Europe/Amsterdam
    });

    // Old daily rule must appear in July 2026! July 11 excluded by EXDATE;VALUE=DATE, July 12 cancelled by RECURRENCE-ID
    const july10 = summerEvents.find(
      (e) => e.uid === "old-daily-rule" && e.startUtc.toISOString() === "2026-07-10T06:00:00.000Z",
    );
    expect(july10).toBeDefined();
    expect(july10?.summary).toBe("Dagelijks onderhoud");
    expect(july10?.isBusy).toBe(true);

    const july11 = summerEvents.find(
      (e) => e.uid === "old-daily-rule" && e.startUtc.toISOString() === "2026-07-11T06:00:00.000Z",
    );
    expect(july11).toBeUndefined();

    const july12 = summerEvents.find(
      (e) => e.externalEventId === "old-daily-rule#20260712T060000Z",
    );
    expect(july12?.isCancelled).toBe(true);
    expect(july12?.isBusy).toBe(false);

    // First Monday of July 2026 is 2026-07-06 at 10:00 CEST = 08:00Z
    const firstMon = summerEvents.find((e) => e.uid === "monthly-first-monday");
    expect(firstMon?.startUtc.toISOString()).toBe("2026-07-06T08:00:00.000Z");

    // UID echo extraction
    const echo = summerEvents.find((e) => e.uid === "eigensauna-booking-bk_77@eigensauna.nl");
    expect(echo?.linkedBookingId).toBe("bk_77");

    // DST spring-forward recurring all-day check: 2026-03-29 must be 23h (23:00Z -> 22:00Z), NOT 24h!
    const dstEvents = parseIcalFeed(ics, {
      windowStartUtc: new Date("2026-03-27T00:00:00Z"),
      windowEndUtc: new Date("2026-04-01T00:00:00Z"),
      defaultTimezone: "Europe/Amsterdam",
    }).filter((e) => e.uid === "allday-dst");
    expect(dstEvents).toHaveLength(3);
    // March 29: 00:00 CET (2026-03-28T23:00Z) to March 30 00:00 CEST (2026-03-29T22:00Z) = 23h!
    expect(dstEvents[1]?.startUtc.toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(dstEvents[1]?.endUtc.toISOString()).toBe("2026-03-29T22:00:00.000Z");
  });

  it("blocks expanded IPv4-mapped IPv6, NAT64, and trailing-dot internal hostnames", async () => {
    const blockedIps = [
      "0:0:0:0:0:ffff:7f00:1",
      "0:0:0:0:0:ffff:127.0.0.1",
      "64:ff9b::169.254.169.254",
      "64:ff9b::7f00:1",
      "fec0::1",
      "2001:db8::1",
    ];
    for (const ip of blockedIps) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    await expect(
      validateExternalCalendarUrl("https://localhost./feed.ics", {
        dnsLookup: async () => ["93.184.216.34"],
      }),
    ).rejects.toMatchObject({ code: "SSRF_HOST_REJECTED" });

    await expect(
      validateExternalCalendarUrl("https://metadata.google.internal./feed.ics", {
        dnsLookup: async () => ["93.184.216.34"],
      }),
    ).rejects.toMatchObject({ code: "SSRF_HOST_REJECTED" });
  });
});

describe("Sync Engine & Outbox — End-to-End Mocked Prisma & Provider Flows", () => {
  it("uses conditional pullChanges (304 Not Modified) for ICAL connections and refreshes daily cache on STALE recovery", async () => {
    let pullCalls = 0;
    let fullCalls = 0;
    const dailyRecomputedDates: string[] = [];

    const icalAdapter: CalendarProviderAdapter = {
      provider: "ICAL",
      accessMode: "READ_ONLY",
      pullChanges: async () => {
        pullCalls++;
        return {
          events: [],
          nextCursor: null,
          isFullSnapshot: false,
          notModified: true,
          etag: '"v1"',
        };
      },
      fullReconcile: async () => {
        fullCalls++;
        return { events: [], nextCursor: null, isFullSnapshot: true };
      },
    };

    const mockPrisma = {
      calendarConnection: {
        findUnique: vi.fn().mockResolvedValue({
          id: "cal_ical_1",
          partnerOrgId: "org_1",
          suiteId: "suite_1",
          provider: "ICAL",
          accessMode: "READ_ONLY",
          externalCalendarId: "ical",
          externalCalendarName: "Feed",
          icalUrl: "https://example.com/feed.ics",
          icalEtag: '"v1"',
          icalLastModified: null,
          accessTokenEnc: null,
          refreshTokenEnc: null,
          tokenExpiresAt: null,
          syncCursor: null,
          webhookChannelId: null,
          webhookResourceId: null,
          webhookSecretEnc: null,
          webhookExpiresAt: null,
          applyBuffersToExternal: true,
          healthStatus: "STALE",
          consecutiveFailures: 3,
          lastSyncedAt: new Date("2026-07-09T10:00:00Z"),
          suite: {
            id: "suite_1",
            name: "Nordic",
            prepBufferMins: 0,
            cleaningBufferMins: 30,
            location: { timezone: "Europe/Amsterdam" },
          },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      calendarSyncLog: { create: vi.fn().mockResolvedValue({}) },
      suiteDailyAvailability: {
        findMany: vi.fn().mockResolvedValue([{ localDate: new Date("2026-07-10T00:00:00Z") }]),
        upsert: vi.fn().mockImplementation(
          async (args: { where: { suiteId_localDate: { localDate: Date } } }) => {
            dailyRecomputedDates.push(
              args.where.suiteId_localDate.localDate.toISOString().slice(0, 10),
            );
          },
        ),
      },
      suiteAvailabilityOverride: { findUnique: vi.fn().mockResolvedValue(null) },
      suite: {
        findUnique: vi.fn().mockResolvedValue({
          id: "suite_1",
          status: "ACTIVE",
          prepBufferMins: 0,
          cleaningBufferMins: 30,
          allowCleaningAfterClose: true,
          slotGranularityMins: 30,
          minLeadTimeMins: 60,
          maxAdvanceDays: 180,
          minDurationMins: 120,
          basePriceCents: 11900,
          externalCalendarStalenessMins: 30,
          location: { timezone: "Europe/Amsterdam", status: "ACTIVE" },
          durationOptions: [{ durationMins: 120, priceCents: 11900, isActive: true }],
          weeklySchedules: [],
          calendarConnections: [
            {
              id: "cal_ical_1",
              healthStatus: "HEALTHY",
              lastSyncedAt: new Date("2026-07-10T12:00:00Z"),
            },
          ],
        }),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
    } as unknown as PrismaClient;

    const summary = await syncInboundConnection({
      connectionId: "cal_ical_1",
      adapter: icalAdapter,
      now: new Date("2026-07-10T12:00:00Z"),
      client: mockPrisma,
    });

    expect(pullCalls).toBe(1);
    expect(fullCalls).toBe(0);
    expect(summary.notModified).toBe(true);
    expect(summary.healthStatus).toBe("HEALTHY");
    // Daily availability cache was refreshed on STALE -> HEALTHY recovery!
    expect(dailyRecomputedDates).toContain("2026-07-10");
  });

  it("outbox refreshes expired OAuth token automatically and falls back to createEvent on 404 EVENT_NOT_FOUND without disconnecting", async () => {
    const prevKey = process.env.CALENDAR_TOKEN_MASTER_KEY_HEX;
    process.env.CALENDAR_TOKEN_MASTER_KEY_HEX = DEV_MASTER_KEY_HEX;

    try {
      const connId = "cal_google_outbox_1";
      const aad = `calconn:${connId}`;
      const expiredTokenEnc = encryptSecret("expired_access_token", { aad });
      const refreshTokenEnc = encryptSecret("valid_refresh_token", { aad });

      let refreshed = false;
      let updateUsedToken = "";
      let createCalled = false;

      const adapter: CalendarProviderAdapter = {
        provider: "GOOGLE",
        accessMode: "READ_WRITE",
        refreshAccessToken: async () => {
          refreshed = true;
          return {
            accessToken: "fresh_access_token",
            refreshToken: "valid_refresh_token",
            expiresAt: new Date("2026-07-10T13:00:00Z"),
          };
        },
        pullChanges: async () => ({ events: [], nextCursor: null, isFullSnapshot: false }),
        fullReconcile: async () => ({ events: [], nextCursor: null, isFullSnapshot: true }),
        updateEvent: async (conn) => {
          updateUsedToken = conn.accessToken ?? "";
          throw new CalendarProviderError({
            provider: "GOOGLE",
            code: "EVENT_NOT_FOUND",
            message: "Externally deleted event",
            httpStatus: 404,
          });
        },
        createEvent: async (conn) => {
          createCalled = true;
          expect(conn.accessToken).toBe("fresh_access_token");
          return { externalEventId: "g_recreated_99", etag: '"new"' };
        },
        deleteEvent: async () => {},
      };

      const jobUpdates: Array<Record<string, unknown>> = [];
      const mappingUpserts: Array<Record<string, unknown>> = [];
      const connUpdates: Array<Record<string, unknown>> = [];

      const connRow = {
        id: connId,
        partnerOrgId: "org_1",
        suiteId: "suite_1",
        provider: "GOOGLE",
        accessMode: "READ_WRITE",
        externalCalendarId: "primary",
        externalCalendarName: "Nordic",
        icalUrl: null,
        icalEtag: null,
        icalLastModified: null,
        accessTokenEnc: expiredTokenEnc,
        refreshTokenEnc,
        // Already expired!
        tokenExpiresAt: new Date("2026-07-10T11:00:00Z"),
        syncCursor: "c1",
        webhookChannelId: null,
        webhookResourceId: null,
        webhookSecretEnc: null,
        webhookExpiresAt: null,
        applyBuffersToExternal: true,
        healthStatus: "HEALTHY",
        suite: { location: { timezone: "Europe/Amsterdam" } },
      };

      const mockPrisma = {
        calendarOutboxJob: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUnique: vi.fn().mockResolvedValue({
            id: "job_1",
            suiteId: "suite_1",
            bookingId: "bk_1",
            operation: "UPDATE",
            status: "PROCESSING",
            attempts: 0,
            maxAttempts: 6,
            booking: {
              id: "bk_1",
              suiteId: "suite_1",
              bookingNumber: "ES-2607-111111",
              status: "CONFIRMED",
              customerName: "Sanne de Vries",
              guestCount: 2,
              durationMins: 120,
              guestStartUtc: new Date("2026-07-11T10:00:00Z"),
              guestEndUtc: new Date("2026-07-11T12:00:00Z"),
              suite: {
                id: "suite_1",
                name: "Nordic",
                location: { name: "Utrecht", timezone: "Europe/Amsterdam" },
              },
            },
          }),
          update: vi.fn().mockImplementation(async (args: { data: Record<string, unknown> }) => {
            jobUpdates.push(args.data);
          }),
        },
        calendarConnection: {
          findMany: vi.fn().mockResolvedValue([connRow]),
          update: vi.fn().mockImplementation(async (args: { data: Record<string, unknown> }) => {
            connUpdates.push(args.data);
          }),
        },
        calendarSyncLog: { create: vi.fn().mockResolvedValue({}) },
        outboundCalendarEvent: {
          findUnique: vi.fn().mockResolvedValue({
            bookingId: "bk_1",
            connectionId: connId,
            externalEventId: "g_deleted_externally",
          }),
          upsert: vi.fn().mockImplementation(async (args: Record<string, unknown>) => {
            mappingUpserts.push(args);
          }),
        },
      } as unknown as PrismaClient;

      const result = await processCalendarOutboxJob({
        jobId: "job_1",
        adapterFactory: () => adapter,
        now: new Date("2026-07-10T12:00:00Z"),
        client: mockPrisma,
      });

      expect(refreshed).toBe(true);
      expect(updateUsedToken).toBe("fresh_access_token");
      expect(createCalled).toBe(true);
      expect(result.status).toBe("COMPLETED");
      expect(result.syncedConnections).toBe(1);
      expect(result.failedConnections).toBe(0);
      // Connection must NOT have been marked DISCONNECTED!
      expect(connUpdates.some((u) => u.healthStatus === "DISCONNECTED")).toBe(false);
      expect(mappingUpserts).toHaveLength(1);
      expect(jobUpdates.at(-1)?.status).toBe("COMPLETED");
    } finally {
      if (prevKey === undefined) {
        delete process.env.CALENDAR_TOKEN_MASTER_KEY_HEX;
      } else {
        process.env.CALENDAR_TOKEN_MASTER_KEY_HEX = prevKey;
      }
    }
  });

  it("outbox skips stale UPDATE when booking was cancelled or moved to a different suite", async () => {
    const jobUpdates: Array<Record<string, unknown>> = [];
    const mockPrisma = {
      calendarOutboxJob: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({
          id: "job_cancelled",
          suiteId: "suite_old",
          bookingId: "bk_moved",
          operation: "UPDATE",
          status: "PROCESSING",
          attempts: 0,
          maxAttempts: 6,
          booking: {
            id: "bk_moved",
            suiteId: "suite_new", // Moved to another suite!
            bookingNumber: "ES-2",
            status: "CONFIRMED",
            customerName: "Eva",
            guestCount: 2,
            durationMins: 120,
            guestStartUtc: new Date("2026-07-11T10:00:00Z"),
            guestEndUtc: new Date("2026-07-11T12:00:00Z"),
            suite: {
              id: "suite_new",
              name: "New Suite",
              location: { name: "Utrecht", timezone: "Europe/Amsterdam" },
            },
          },
        }),
        update: vi.fn().mockImplementation(async (args: { data: Record<string, unknown> }) => {
          jobUpdates.push(args.data);
        }),
      },
    } as unknown as PrismaClient;

    const adapterSpy = vi.fn();
    const res = await processCalendarOutboxJob({
      jobId: "job_cancelled",
      adapterFactory: () => {
        adapterSpy();
        return new IcalCalendarAdapter();
      },
      now: new Date("2026-07-10T12:00:00Z"),
      client: mockPrisma,
    });

    expect(res.status).toBe("COMPLETED");
    expect(res.syncedConnections).toBe(0);
    expect(res.failedConnections).toBe(0);
    expect(adapterSpy).not.toHaveBeenCalled();
    expect(jobUpdates.at(-1)?.status).toBe("COMPLETED");
  });

  it("syncInboundConnection detects transparent echo as PARTNER_EDITED_EXTERNALLY, suppresses in-flight reschedule echoes, suppresses cross-suite echoes, and retries once on 401", async () => {
    const prevKey = process.env.CALENDAR_TOKEN_MASTER_KEY_HEX;
    process.env.CALENDAR_TOKEN_MASTER_KEY_HEX = DEV_MASTER_KEY_HEX;

    try {
      const connId = "cal_google_echo_1";
      const aad = `calconn:${connId}`;
      const tokenEnc = encryptSecret("stale_token", { aad });
      const refreshEnc = encryptSecret("valid_refresh", { aad });

      let pullAttempt = 0;
      const adapter: CalendarProviderAdapter = {
        provider: "GOOGLE",
        accessMode: "READ_WRITE",
        refreshAccessToken: async () => ({
          accessToken: "fresh_token_after_401",
          refreshToken: "valid_refresh",
          expiresAt: new Date("2026-07-10T13:00:00Z"),
        }),
        pullChanges: async (conn) => {
          pullAttempt++;
          if (pullAttempt === 1) {
            throw new CalendarProviderError({
              provider: "GOOGLE",
              code: "AUTH_REVOKED",
              message: "401 expired",
              httpStatus: 401,
            });
          }
          expect(conn.accessToken).toBe("fresh_token_after_401");
          return {
            nextCursor: "cursor_v2",
            isFullSnapshot: false,
            events: [
              // 1. Confirmed booking marked Free/Transparent externally -> MUST raise PARTNER_EDITED_EXTERNALLY
              {
                externalEventId: "g_bk_free",
                title: "EigenSauna bk_free",
                startUtc: new Date("2026-07-11T10:00:00Z"),
                endUtc: new Date("2026-07-11T12:00:00Z"),
                isBusy: false,
                isDeleted: false,
                linkedBookingId: "bk_free",
              },
              // 2. Booking with in-flight PENDING outbox update (time mismatch is expected) -> MUST NOT raise conflict
              {
                externalEventId: "g_bk_inflight",
                title: "EigenSauna bk_inflight",
                startUtc: new Date("2026-07-11T13:00:00Z"),
                endUtc: new Date("2026-07-11T15:00:00Z"),
                isBusy: true,
                isDeleted: false,
                linkedBookingId: "bk_inflight",
              },
              // 3. Booking moved to another suite -> MUST be suppressed, NOT imported as EXTERNAL_BUSY
              {
                externalEventId: "g_bk_moved",
                title: "EigenSauna bk_moved",
                startUtc: new Date("2026-07-11T16:00:00Z"),
                endUtc: new Date("2026-07-11T18:00:00Z"),
                isBusy: true,
                isDeleted: false,
                linkedBookingId: "bk_moved",
              },
            ],
          };
        },
        fullReconcile: async () => ({ events: [], nextCursor: null, isFullSnapshot: true }),
        createEvent: async () => ({ externalEventId: "x" }),
        updateEvent: async () => ({ etag: "x" }),
        deleteEvent: async () => {},
      };

      const createdConflicts: Array<Record<string, unknown>> = [];
      const upsertedExternals: Array<Record<string, unknown>> = [];

      const bookingsById = new Map([
        [
          "bk_free",
          {
            id: "bk_free",
            partnerOrgId: "org_1",
            suiteId: "suite_1",
            bookingNumber: "ES-FREE",
            status: "CONFIRMED",
            guestStartUtc: new Date("2026-07-11T10:00:00Z"),
            guestEndUtc: new Date("2026-07-11T12:00:00Z"),
          },
        ],
        [
          "bk_inflight",
          {
            id: "bk_inflight",
            partnerOrgId: "org_1",
            suiteId: "suite_1",
            bookingNumber: "ES-INFLIGHT",
            status: "CONFIRMED",
            guestStartUtc: new Date("2026-07-11T14:00:00Z"), // Moved +1h in DB; outbox pending
            guestEndUtc: new Date("2026-07-11T16:00:00Z"),
          },
        ],
        [
          "bk_moved",
          {
            id: "bk_moved",
            partnerOrgId: "org_1",
            suiteId: "suite_other", // Moved to different suite!
            bookingNumber: "ES-MOVED",
            status: "CONFIRMED",
            guestStartUtc: new Date("2026-07-11T16:00:00Z"),
            guestEndUtc: new Date("2026-07-11T18:00:00Z"),
          },
        ],
      ]);

      const txMock = {
        $executeRaw: vi.fn().mockResolvedValue(0),
        $queryRaw: vi.fn().mockResolvedValue([]),
        outboundCalendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
        booking: {
          findUnique: vi.fn().mockImplementation(async (args: { where: { id: string } }) =>
            bookingsById.get(args.where.id) ?? null,
          ),
          findMany: vi.fn().mockResolvedValue([...bookingsById.values()]),
        },
        calendarOutboxJob: {
          findMany: vi.fn().mockResolvedValue([{ bookingId: "bk_inflight" }]),
        },
        bookingConflict: {
          findFirst: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
          create: vi.fn().mockImplementation(async (args: { data: Record<string, unknown> }) => {
            createdConflicts.push(args.data);
            return { id: `conf_${createdConflicts.length}` };
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        externalCalendarEvent: {
          findUnique: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
          upsert: vi.fn().mockImplementation(async (args: Record<string, unknown>) => {
            upsertedExternals.push(args);
            return { id: "ext_row" };
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        calendarConnection: { update: vi.fn().mockResolvedValue({}) },
        calendarSyncLog: { create: vi.fn().mockResolvedValue({}) },
      };

      const mockPrisma = {
        calendarConnection: {
          findUnique: vi.fn().mockResolvedValue({
            id: connId,
            partnerOrgId: "org_1",
            suiteId: "suite_1",
            provider: "GOOGLE",
            accessMode: "READ_WRITE",
            externalCalendarId: "primary",
            externalCalendarName: "Nordic",
            icalUrl: null,
            icalEtag: null,
            icalLastModified: null,
            accessTokenEnc: tokenEnc,
            refreshTokenEnc: refreshEnc,
            tokenExpiresAt: new Date("2026-07-10T12:30:00Z"),
            syncCursor: "cursor_v1",
            webhookChannelId: null,
            webhookResourceId: null,
            webhookSecretEnc: null,
            webhookExpiresAt: null,
            applyBuffersToExternal: true,
            healthStatus: "HEALTHY",
            consecutiveFailures: 0,
            lastSyncedAt: new Date("2026-07-10T11:55:00Z"),
            suite: {
              id: "suite_1",
              name: "Nordic",
              prepBufferMins: 0,
              cleaningBufferMins: 30,
              location: { timezone: "Europe/Amsterdam" },
            },
          }),
          update: vi.fn().mockResolvedValue({}),
        },
        calendarSyncLog: { create: vi.fn().mockResolvedValue({}) },
        $transaction: vi.fn().mockImplementation(async (fn: (tx: typeof txMock) => Promise<unknown>) =>
          fn(txMock),
        ),
        suiteDailyAvailability: {
          findMany: vi.fn().mockResolvedValue([]),
          upsert: vi.fn().mockResolvedValue({}),
        },
        suiteAvailabilityOverride: { findUnique: vi.fn().mockResolvedValue(null) },
        suite: {
          findUnique: vi.fn().mockResolvedValue({
            id: "suite_1",
            status: "ACTIVE",
            prepBufferMins: 0,
            cleaningBufferMins: 30,
            allowCleaningAfterClose: true,
            slotGranularityMins: 30,
            minLeadTimeMins: 60,
            maxAdvanceDays: 180,
            minDurationMins: 120,
            basePriceCents: 11900,
            externalCalendarStalenessMins: 30,
            location: { timezone: "Europe/Amsterdam", status: "ACTIVE" },
            durationOptions: [{ durationMins: 120, priceCents: 11900, isActive: true }],
            weeklySchedules: [],
            calendarConnections: [
              {
                id: connId,
                healthStatus: "HEALTHY",
                lastSyncedAt: new Date("2026-07-10T12:00:00Z"),
              },
            ],
          }),
        },
        $queryRaw: vi.fn().mockResolvedValue([]),
      } as unknown as PrismaClient;

      const summary = await syncInboundConnection({
        connectionId: connId,
        adapter,
        now: new Date("2026-07-10T12:00:00Z"),
        client: mockPrisma,
      });

      expect(pullAttempt).toBe(2);
      expect(summary.healthStatus).toBe("HEALTHY");
      // Exactly 1 conflict: bk_free marked transparent! Neither bk_inflight nor bk_moved raised a conflict.
      expect(createdConflicts).toHaveLength(1);
      expect(createdConflicts[0]).toMatchObject({
        bookingId: "bk_free",
        conflictType: "PARTNER_EDITED_EXTERNALLY",
      });
      // None of the three EigenSauna echoes should have been imported as external events!
      expect(upsertedExternals).toHaveLength(0);
    } finally {
      if (prevKey === undefined) {
        delete process.env.CALENDAR_TOKEN_MASTER_KEY_HEX;
      } else {
        process.env.CALENDAR_TOKEN_MASTER_KEY_HEX = prevKey;
      }
    }
  });
});
