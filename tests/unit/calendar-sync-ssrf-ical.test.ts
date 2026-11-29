import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CalendarProviderError,
  createPinnedDnsLookup,
  decryptSecret,
  encryptSecret,
  generateOutboundIcalFeed,
  GoogleCalendarAdapter,
  IcalCalendarAdapter,
  isPrivateOrReservedIp,
  MicrosoftGraphAdapter,
  MS_SUBSCRIPTION_TTL_MINS,
  parseIcalFeed,
  safeFetchExternalUrl,
  signOAuthState,
  validateExternalCalendarUrl,
  verifyOAuthState,
  type DecryptedCalendarConnection,
} from "@privesauna/calendar-sync";
import { ApiError } from "@privesauna/shared";

const testKey = crypto.randomBytes(32);

function makeConn(
  overrides: Partial<DecryptedCalendarConnection> = {},
): DecryptedCalendarConnection {
  return {
    id: "cal_test_1",
    partnerOrgId: "org_1",
    suiteId: "suite_1",
    provider: "GOOGLE",
    accessMode: "READ_WRITE",
    externalCalendarId: "primary",
    externalCalendarName: "Suite 1",
    icalUrl: null,
    icalEtag: null,
    icalLastModified: null,
    accessToken: "ya29.test-token",
    refreshToken: "1//refresh-token",
    tokenExpiresAt: new Date(Date.now() + 3600_000),
    syncCursor: "sync_cursor_1",
    webhookChannelId: "chan_123",
    webhookResourceId: "res_456",
    webhookSecret: "super-secret-hmac-token",
    webhookExpiresAt: new Date(Date.now() + 86_400_000),
    applyBuffersToExternal: true,
    timezone: "Europe/Amsterdam",
    ...overrides,
  };
}

describe("Token Vault AES-256-GCM & OAuth State", () => {
  it("encrypts and decrypts secrets with AAD binding and detects tampering", () => {
    const secret = "1//0gRefreshToken_VerySensitive";
    const enc = encryptSecret(secret, { key: testKey, aad: "calconn:123" });
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc, { key: testKey, aad: "calconn:123" })).toBe(secret);

    // Wrong AAD must fail authentication
    expect(() => decryptSecret(enc, { key: testKey, aad: "calconn:999" })).toThrow(ApiError);

    // Tampered ciphertext must fail authentication
    const parts = enc.split(".");
    parts[3] = `${parts[3]!.slice(0, -2)}AA`;
    expect(() => decryptSecret(parts.join("."), { key: testKey, aad: "calconn:123" })).toThrow(
      ApiError,
    );
  });

  it("signs and verifies OAuth state and rejects expired or tampered states", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");
    const state = signOAuthState(
      { provider: "GOOGLE", suiteId: "s1", partnerOrgId: "p1" },
      { key: testKey, now, ttlMs: 60_000 },
    );
    const verified = verifyOAuthState<{ provider: string; suiteId: string }>(state, {
      key: testKey,
      now: new Date("2026-11-29T12:00:30.000Z"),
    });
    expect(verified.suiteId).toBe("s1");

    // Expired
    expect(() =>
      verifyOAuthState(state, {
        key: testKey,
        now: new Date("2026-11-29T12:02:00.000Z"),
      }),
    ).toThrow(ApiError);

    // Tampered signature
    expect(() => verifyOAuthState(`${state}x`, { key: testKey, now })).toThrow(ApiError);
  });
});

describe("SSRF Protection for iCal Feeds", () => {
  it("identifies private, loopback, link-local, metadata, expanded IPv6, NAT64, 6to4, Teredo, and IPv4-mapped IPv6 addresses", () => {
    const blocked = [
      "127.0.0.1",
      "127.0.1.5",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.10",
      "192.88.99.1", // Deprecated 6to4 relay anycast
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::",
      "::1",
      // Non-canonical / expanded IPv6 loopback & unspecified bypasses
      "0:0:0:0:0:0:0:1",
      "0000:0000:0000:0000:0000:0000:0000:0001",
      "0:0:0:0:0:0:0:0",
      // Expanded IPv4-mapped IPv6 bypasses
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "0:0:0:0:0:ffff:127.0.0.1",
      "0000:0000:0000:0000:0000:ffff:7f00:0001",
      "0::ffff:169.254.169.254",
      // Deprecated IPv4-compatible & IPv4-translated IPv6
      "::127.0.0.1",
      "::7f00:1",
      "::ffff:0:127.0.0.1",
      // NAT64, 6to4, Teredo, Benchmarking, Documentation, Discard, Site-local, ULA, Link-local, Multicast
      "64:ff9b::169.254.169.254",
      "64:ff9b::7f00:1",
      "64:ff9b:1::1",
      "2002:7f00:0001::1",
      "2002:a9fe:a9fe::1",
      "2001::1",
      "2001:2::1",
      "2001:db8::1",
      "100::1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "fec0::1",
      "ff02::1",
      // Zone IDs and unparseable values (fail-closed)
      "fe80::1%eth0",
      "not-an-ip",
    ];
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    const allowed = [
      "93.184.216.34",
      "1.1.1.1",
      "8.8.8.8",
      "2606:4700:4700::1111",
      "2001:4860:4860::8888",
      "::ffff:93.184.216.34",
    ];
    for (const ip of allowed) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be allowed`).toBe(false);
    }
  });

  it("rewrites webcal:// to https:// and blocks insecure schemes, credentials, ports, trailing-dot internal hosts, and private DNS", async () => {
    const publicDns = async () => ["93.184.216.34"];
    const ok = await validateExternalCalendarUrl("webcal://calendar.example.com/suite.ics", {
      dnsLookup: publicDns,
    });
    expect(ok.normalizedUrl).toBe("https://calendar.example.com/suite.ics");

    await expect(
      validateExternalCalendarUrl("webcal://calendar.example.com/suite.ics", {
        dnsLookup: publicDns,
        allowWebcal: false,
      }),
    ).rejects.toMatchObject({ code: "SSRF_PROTOCOL_REJECTED" });

    await expect(
      validateExternalCalendarUrl("http://calendar.example.com/suite.ics", {
        dnsLookup: publicDns,
      }),
    ).rejects.toMatchObject({ code: "SSRF_PROTOCOL_REJECTED" });

    await expect(
      validateExternalCalendarUrl("https://user:pass@calendar.example.com/suite.ics", {
        dnsLookup: publicDns,
      }),
    ).rejects.toMatchObject({ code: "SSRF_CREDENTIALS_REJECTED" });

    await expect(
      validateExternalCalendarUrl("https://calendar.example.com:8443/suite.ics", {
        dnsLookup: publicDns,
      }),
    ).rejects.toMatchObject({ code: "SSRF_PORT_REJECTED" });

    // Trailing-dot and single-label internal hostname bypass attempts
    for (const internalUrl of [
      "https://localhost./feed.ics",
      "https://metadata.google.internal./computeMetadata/v1/",
      "https://printer.local./feed.ics",
      "https://postgres/feed.ics",
      "https://redis/feed.ics",
      "https://router.home.arpa/feed.ics",
    ]) {
      await expect(
        validateExternalCalendarUrl(internalUrl, { dnsLookup: publicDns }),
        `Expected ${internalUrl} to be rejected`,
      ).rejects.toMatchObject({ code: "SSRF_HOST_REJECTED" });
    }

    // Dual-record DNS where one IP is public and another is metadata/private -> must fail-closed
    await expect(
      validateExternalCalendarUrl("https://evil-rebind.example.com/feed.ics", {
        dnsLookup: async () => ["93.184.216.34", "169.254.169.254"],
      }),
    ).rejects.toMatchObject({ code: "SSRF_PRIVATE_IP_REJECTED" });
  });

  it("pins DNS resolution strictly to pre-validated public IPs to prevent DNS rebinding", async () => {
    const pinnedLookup = createPinnedDnsLookup(["169.254.169.254", "93.184.216.34", "2606:4700:4700::1111"]);

    const single = await new Promise<{ address: string; family?: number }>((resolve, reject) => {
      pinnedLookup("rebind.example.com", {}, (err, address, family) => {
        if (err) reject(err);
        else resolve({ address: String(address), family });
      });
    });
    expect(single).toEqual({ address: "93.184.216.34", family: 4 });

    const all = await new Promise<Array<{ address: string; family: number }>>((resolve, reject) => {
      pinnedLookup("rebind.example.com", { all: true }, (err, addresses) => {
        if (err) reject(err);
        else resolve(addresses as Array<{ address: string; family: number }>);
      });
    });
    expect(all).toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ]);
  });

  it("blocks redirect chains to private IPs or webcal://, strips sensitive headers cross-origin, enforces body streaming timeout, and caps payload size", async () => {
    const dnsLookup = async (host: string) =>
      host === "public.example.com" || host === "cdn.other.example"
        ? ["93.184.216.34"]
        : ["169.254.169.254"];

    const redirectFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://metadata.internal-target.example/latest/meta-data/" },
      });

    await expect(
      safeFetchExternalUrl("https://public.example.com/cal.ics", {
        dnsLookup,
        fetchImpl: redirectFetch,
      }),
    ).rejects.toMatchObject({ code: "SSRF_PRIVATE_IP_REJECTED" });

    // Redirect to webcal:// must be blocked (only initial input allows webcal://)
    await expect(
      safeFetchExternalUrl("https://public.example.com/cal.ics", {
        dnsLookup,
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: "webcal://cdn.other.example/cal.ics" },
          }),
      }),
    ).rejects.toMatchObject({ code: "SSRF_PROTOCOL_REJECTED" });

    // Cross-origin redirect must strip sensitive & conditional headers
    const seenHeaders: Array<Record<string, string>> = [];
    const crossOriginFetch: typeof fetch = async (url, init) => {
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      if (String(url).startsWith("https://public.example.com/")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://cdn.other.example/final.ics" },
        });
      }
      return new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR", { status: 200 });
    };

    const crossRes = await safeFetchExternalUrl("https://public.example.com/cal.ics", {
      dnsLookup,
      fetchImpl: crossOriginFetch,
      headers: {
        Authorization: "Bearer top-secret",
        Cookie: "sid=secret",
        "If-None-Match": '"v1"',
      },
    });
    expect(crossRes.finalUrl).toBe("https://cdn.other.example/final.ics");
    expect(seenHeaders[0]?.Authorization).toBe("Bearer top-secret");
    expect(seenHeaders[1]?.Authorization).toBeUndefined();
    expect(seenHeaders[1]?.Cookie).toBeUndefined();
    expect(seenHeaders[1]?.["If-None-Match"]).toBeUndefined();

    // Slowloris / stalled response stream after headers arrive MUST trigger timeout
    const slowBodyFetch: typeof fetch = async () =>
      new Response(
        new ReadableStream({
          start() {
            // Never enqueues or closes (simulates tarpit server after 200 headers)
          },
        }),
        { status: 200 },
      );

    await expect(
      safeFetchExternalUrl("https://public.example.com/tarpit.ics", {
        dnsLookup,
        fetchImpl: slowBodyFetch,
        timeoutMs: 60,
      }),
    ).rejects.toMatchObject({ code: "ICAL_FETCH_TIMEOUT" });

    const oversizedFetch: typeof fetch = async () =>
      new Response("X".repeat(2048), { status: 200 });

    await expect(
      safeFetchExternalUrl("https://public.example.com/huge.ics", {
        dnsLookup,
        fetchImpl: oversizedFetch,
        maxBytes: 1024,
      }),
    ).rejects.toMatchObject({ code: "ICAL_PAYLOAD_TOO_LARGE" });
  });
});

describe("RFC 5545 iCal Parser, RRULE Expander & Outbound Feed", () => {
  it("parses Europe/Amsterdam TZIDs, ignores TRANSPARENT/CANCELLED, and expands RRULE + EXDATE + RECURRENCE-ID", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//NL",
      // Regular busy event in Amsterdam summer time (CEST = UTC+2)
      "BEGIN:VEVENT",
      "UID:ev-regular",
      "SUMMARY:Prive boeking\\, onderhoud",
      "DTSTART;TZID=Europe/Amsterdam:20260710T140000",
      "DTEND;TZID=Europe/Amsterdam:20260710T160000",
      "TRANSP:OPAQUE",
      "END:VEVENT",
      // Transparent (Free) event -> must have isBusy = false
      "BEGIN:VEVENT",
      "UID:ev-free",
      "SUMMARY:Vrije herinnering",
      "DTSTART:20260710T100000Z",
      "DTEND:20260710T110000Z",
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
      // Cancelled event -> isCancelled = true, isBusy = false
      "BEGIN:VEVENT",
      "UID:ev-cancelled",
      "SUMMARY:Geannuleerd",
      "DTSTART:20260711T100000Z",
      "DTEND:20260711T120000Z",
      "STATUS:CANCELLED",
      "END:VEVENT",
      // Weekly recurring maintenance Mon & Wed (3 occurrences), excluding Wed July 15, overriding Mon July 20
      "BEGIN:VEVENT",
      "UID:ev-recurring",
      "SUMMARY:Wekelijks onderhoud",
      "DTSTART;TZID=Europe/Amsterdam:20260713T090000",
      "DTEND;TZID=Europe/Amsterdam:20260713T100000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=3",
      "EXDATE;TZID=Europe/Amsterdam:20260715T090000",
      "END:VEVENT",
      // Override for Mon July 20 -> moved to 11:00-12:00 CEST
      "BEGIN:VEVENT",
      "UID:ev-recurring",
      "RECURRENCE-ID;TZID=Europe/Amsterdam:20260720T090000",
      "SUMMARY:Verplaatst onderhoud",
      "DTSTART;TZID=Europe/Amsterdam:20260720T110000",
      "DTEND;TZID=Europe/Amsterdam:20260720T120000",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseIcalFeed(ics, {
      windowStartUtc: new Date("2026-07-01T00:00:00.000Z"),
      windowEndUtc: new Date("2026-07-31T23:59:59.000Z"),
      defaultTimezone: "Europe/Amsterdam",
    });

    const regular = parsed.find((e) => e.uid === "ev-regular");
    expect(regular?.summary).toBe("Prive boeking, onderhoud");
    expect(regular?.startUtc.toISOString()).toBe("2026-07-10T12:00:00.000Z"); // 14:00 CEST
    expect(regular?.endUtc.toISOString()).toBe("2026-07-10T14:00:00.000Z"); // 16:00 CEST
    expect(regular?.isBusy).toBe(true);

    const free = parsed.find((e) => e.uid === "ev-free");
    expect(free?.isBusy).toBe(false);

    const cancelled = parsed.find((e) => e.uid === "ev-cancelled");
    expect(cancelled?.isCancelled).toBe(true);
    expect(cancelled?.isBusy).toBe(false);

    const recurring = parsed.filter((e) => e.uid === "ev-recurring");
    // 3 occurrences minus 1 EXDATE = 2 occurrences (July 13 09:00 CEST + July 20 overridden to 11:00 CEST)
    expect(recurring).toHaveLength(2);
    expect(recurring[0]?.startUtc.toISOString()).toBe("2026-07-13T07:00:00.000Z");
    expect(recurring[1]?.summary).toBe("Verplaatst onderhoud");
    expect(recurring[1]?.startUtc.toISOString()).toBe("2026-07-20T09:00:00.000Z");
  });

  it("handles 304 Not Modified cleanly in IcalCalendarAdapter", async () => {
    const adapter = new IcalCalendarAdapter({
      dnsLookup: async () => ["93.184.216.34"],
      fetchImpl: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        expect(headers["If-None-Match"]).toBe('"etag-v1"');
        return new Response(null, { status: 304, headers: { etag: '"etag-v1"' } });
      },
    });

    const result = await adapter.pullChanges(
      makeConn({
        provider: "ICAL",
        accessMode: "READ_ONLY",
        icalUrl: "https://partner-cal.example.com/suite.ics",
        icalEtag: '"etag-v1"',
      }),
    );

    expect(result.notModified).toBe(true);
    expect(result.events).toHaveLength(0);
  });

  it("generates a valid EigenSauna outbound .ics feed without leaking email/phone PII", () => {
    const feed = generateOutboundIcalFeed({
      suiteName: "Nordic Cedar Suite",
      locationName: "EigenSauna Utrecht",
      bookings: [
        {
          id: "bk_1",
          bookingNumber: "ES-2611-ABCDEF",
          customerName: "Sanne de Vries",
          guestCount: 2,
          guestStartUtc: new Date("2026-12-01T13:00:00.000Z"),
          guestEndUtc: new Date("2026-12-01T15:00:00.000Z"),
          updatedAt: new Date("2026-11-29T10:00:00.000Z"),
        },
      ],
    });

    expect(feed).toContain("PRODID:-//EigenSauna//Suite Calendar Feed//NL");
    expect(feed).toContain("SUMMARY:EigenSauna ES-2611-ABCDEF — Sanne (2p)");
    expect(feed).toContain("X-EIGENSAUNA-BOOKING-ID:bk_1");
    expect(feed).not.toContain("de Vries");
  });

  it("escapes bare CR characters in outbound .ics feeds and bounds RRULE amplification bombs", () => {
    const feed = generateOutboundIcalFeed({
      suiteName: "Suite\rBEGIN:VEVENT\rSUMMARY:Injected",
      locationName: "EigenSauna\u0000Utrecht",
      bookings: [],
    });
    expect(feed).not.toMatch(/(^|\r\n)BEGIN:VEVENT/);
    expect(feed).toContain("Suite\\nBEGIN:VEVENT\\nSUMMARY:Injected");

    // RRULE expansion bomb bounded by maxEmittedEvents
    const manyRecurring = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      ...Array.from({ length: 10 }, (_, i) =>
        [
          "BEGIN:VEVENT",
          `UID:bomb-${i}`,
          "DTSTART:20260701T100000Z",
          "DTEND:20260701T110000Z",
          "RRULE:FREQ=DAILY;COUNT=100",
          "END:VEVENT",
        ].join("\r\n"),
      ),
      "END:VCALENDAR",
    ].join("\r\n");

    const bounded = parseIcalFeed(manyRecurring, {
      windowStartUtc: new Date("2026-07-01T00:00:00.000Z"),
      windowEndUtc: new Date("2026-12-31T23:59:59.000Z"),
      maxEmittedEvents: 25,
    });
    expect(bounded).toHaveLength(25);
  });

  it("sanitizes raw network errors in IcalCalendarAdapter without leaking internal host/IP details", async () => {
    const adapter = new IcalCalendarAdapter({
      dnsLookup: async () => ["93.184.216.34"],
      fetchImpl: async () => {
        throw new Error("connect ECONNREFUSED 10.20.30.40:443");
      },
    });

    await expect(
      adapter.pullChanges(
        makeConn({
          provider: "ICAL",
          accessMode: "READ_ONLY",
          icalUrl: "https://partner-cal.example.com/suite.ics",
        }),
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof CalendarProviderError &&
        err.code === "UPSTREAM_UNAVAILABLE" &&
        !err.message.includes("10.20.30.40") &&
        !err.message.includes("ECONNREFUSED"),
    );
  });
});

describe("Google Calendar & Microsoft Graph Adapter HTTP Contracts", () => {
  it("Google adapter classifies 410 Gone as SYNC_TOKEN_EXPIRED, 401 as AUTH_REVOKED, and verifies webhook HMAC", async () => {
    const adapter410 = new GoogleCalendarAdapter({
      fetchImpl: async () => new Response("Sync token is no longer valid", { status: 410 }),
    });
    await expect(adapter410.pullChanges(makeConn())).rejects.toSatisfy(
      (err: unknown) => err instanceof CalendarProviderError && err.isSyncTokenExpired,
    );

    const adapter401 = new GoogleCalendarAdapter({
      fetchImpl: async () => new Response("Invalid Credentials", { status: 401 }),
    });
    await expect(adapter401.pullChanges(makeConn())).rejects.toSatisfy(
      (err: unknown) => err instanceof CalendarProviderError && err.isAuthOrGoneError,
    );

    const conn = makeConn();
    const okHeaders = new Headers({
      "x-goog-channel-id": "chan_123",
      "x-goog-channel-token": "super-secret-hmac-token",
    });
    expect(adapter410.verifyWebhookRequest(okHeaders, "", conn)).toBe(true);

    const badHeaders = new Headers({
      "x-goog-channel-id": "chan_123",
      "x-goog-channel-token": "wrong-token",
    });
    expect(adapter410.verifyWebhookRequest(badHeaders, "", conn)).toBe(false);
  });

  it("Microsoft adapter parses calendarView/delta, sets transactionId, and enforces <3-day subscription TTL", async () => {
    let capturedCreateBody: Record<string, unknown> | null = null;
    let capturedSubBody: Record<string, unknown> | null = null;

    const adapter = new MicrosoftGraphAdapter({
      fetchImpl: async (url, init) => {
        const u = String(url);
        if (u.includes("/calendarView/delta")) {
          return new Response(
            JSON.stringify({
              value: [
                {
                  id: "ms_ev_1",
                  subject: "Extern geblokkeerd",
                  showAs: "busy",
                  start: { dateTime: "2026-12-05T12:00:00", timeZone: "UTC" },
                  end: { dateTime: "2026-12-05T14:00:00", timeZone: "UTC" },
                },
                {
                  id: "ms_ev_echo",
                  subject: "EigenSauna echo",
                  showAs: "busy",
                  transactionId: "eigensauna:bk_echo_99",
                  start: { dateTime: "2026-12-05T16:00:00", timeZone: "UTC" },
                  end: { dateTime: "2026-12-05T18:00:00", timeZone: "UTC" },
                },
              ],
              "@odata.deltaLink": "https://graph.microsoft.com/v1.0/delta?token=abc",
            }),
            { status: 200 },
          );
        }
        if (u.endsWith("/events") && init?.method === "POST") {
          capturedCreateBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(JSON.stringify({ id: "ms_created_1", "@odata.etag": "W/1" }), {
            status: 201,
          });
        }
        if (u.endsWith("/subscriptions") && init?.method === "POST") {
          capturedSubBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(
            JSON.stringify({
              id: "ms_sub_1",
              resource: "/me/calendars/primary/events",
              expirationDateTime: capturedSubBody.expirationDateTime,
            }),
            { status: 201 },
          );
        }
        return new Response("Not found", { status: 404 });
      },
    });

    const conn = makeConn({ provider: "MICROSOFT", syncCursor: null });
    const delta = await adapter.fullReconcile(conn);
    expect(delta.nextCursor).toBe("https://graph.microsoft.com/v1.0/delta?token=abc");
    expect(delta.events).toHaveLength(2);
    expect(delta.events[1]?.linkedBookingId).toBe("bk_echo_99");

    const created = await adapter.createEvent(conn, {
      bookingId: "bk_55",
      bookingNumber: "ES-2611-555555",
      suiteName: "Cedar",
      locationName: "Utrecht",
      customerFirstName: "Lotte",
      guestCount: 2,
      durationMins: 120,
      guestStartUtc: new Date("2026-12-06T12:00:00.000Z"),
      guestEndUtc: new Date("2026-12-06T14:00:00.000Z"),
      dashboardUrl: "http://localhost:3000/nl/partner",
    });
    expect(created.externalEventId).toBe("ms_created_1");
    expect(capturedCreateBody?.transactionId).toBe("eigensauna:bk_55");

    const now = new Date("2026-11-29T12:00:00.000Z");
    const sub = await adapter.registerWebhook(
      conn,
      "https://eigensauna.nl/api/v1/webhooks/calendars/microsoft",
      { now },
    );
    const ttlMins = Math.round((sub.expiresAt.getTime() - now.getTime()) / 60_000);
    expect(ttlMins).toBe(MS_SUBSCRIPTION_TTL_MINS);
    expect(ttlMins).toBeLessThan(4230); // Strictly below Microsoft's ~4,230m cap

    // clientState verification
    const msConn = makeConn({
      provider: "MICROSOFT",
      webhookChannelId: sub.channelId,
      webhookSecret: sub.secret,
    });
    expect(
      adapter.verifyWebhookRequest(
        new Headers(),
        JSON.stringify({ value: [{ subscriptionId: sub.channelId, clientState: sub.secret }] }),
        msConn,
      ),
    ).toBe(true);
    expect(
      adapter.verifyWebhookRequest(
        new Headers(),
        JSON.stringify({ value: [{ subscriptionId: sub.channelId, clientState: "tampered" }] }),
        msConn,
      ),
    ).toBe(false);
  });

  it("Microsoft adapter blocks SSRF and bearer token exfiltration via off-origin syncCursor or @odata.nextLink", async () => {
    let calledUrls: string[] = [];
    const adapter = new MicrosoftGraphAdapter({
      fetchImpl: async (url) => {
        const u = String(url);
        calledUrls.push(u);
        return new Response(
          JSON.stringify({
            value: [],
            "@odata.nextLink": "https://169.254.169.254/latest/meta-data/",
          }),
          { status: 200 },
        );
      },
    });

    // Malicious syncCursor pointing to attacker/metadata host must be blocked BEFORE fetch
    await expect(
      adapter.pullChanges(
        makeConn({
          provider: "MICROSOFT",
          syncCursor: "https://evil.example.com/steal-token",
        }),
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof CalendarProviderError && err.code === "SSRF_BLOCKED",
    );
    expect(calledUrls).toEqual([]);

    // Malicious @odata.nextLink returned on page 1 must be blocked BEFORE fetching page 2
    calledUrls = [];
    await expect(
      adapter.fullReconcile(makeConn({ provider: "MICROSOFT", syncCursor: null })),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof CalendarProviderError && err.code === "SSRF_BLOCKED",
    );
    expect(calledUrls).toHaveLength(1);
    expect(calledUrls[0]).toMatch(/^https:\/\/graph\.microsoft\.com\//);
  });
});
