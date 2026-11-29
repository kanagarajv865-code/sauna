import { describe, expect, it } from "vitest";
import {
  CalendarProviderError,
  GoogleCalendarAdapter,
  MicrosoftGraphAdapter,
  type DecryptedCalendarConnection,
} from "@privesauna/calendar-sync";
import { collectAffectedDates } from "../../packages/calendar-sync/src/sync-engine";
import {
  DEFAULT_QUEUE_JOB_OPTIONS,
  parseRedisConnectionOptions,
  SCHEDULER_JOB_OPTS,
} from "../../apps/worker/src/queues";

const baseConn: DecryptedCalendarConnection = {
  id: "conn_test_1",
  suiteId: "suite_test_1",
  partnerOrgId: "org_test_1",
  provider: "GOOGLE",
  accessMode: "READ_WRITE",
  externalCalendarId: "primary",
  externalCalendarName: "Primary",
  timezone: "Europe/Amsterdam",
  accessToken: "tok_test",
  refreshToken: "ref_test",
  tokenExpiresAt: new Date(Date.now() + 3600_000),
  icalUrl: null,
  icalEtag: null,
  icalLastModified: null,
  syncCursor: "cursor_old",
  webhookChannelId: null,
  webhookResourceId: null,
  webhookSecret: null,
  webhookExpiresAt: null,
};

describe("Worker queue options & Redis URL parsing", () => {
  it("strips brackets from IPv6 Redis hostnames and ignores invalid DB indices", () => {
    const ipv6 = parseRedisConnectionOptions("redis://[::1]:6380/2");
    expect(ipv6).toMatchObject({
      host: "::1",
      port: 6380,
      db: 2,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });

    const invalidDb = parseRedisConnectionOptions("redis://localhost:6379/notanumber");
    expect(invalidDb).toMatchObject({
      host: "localhost",
      port: 6379,
    });
    expect("db" in invalidDb).toBe(false);

    const tlsUrl = parseRedisConnectionOptions("rediss://user:p%40ss@cache.eu.example.com:6380/3");
    expect(tlsUrl).toMatchObject({
      host: "cache.eu.example.com",
      port: 6380,
      username: "user",
      password: "p@ss",
      db: 3,
      tls: {},
    });
  });

  it("enforces bounded job retention and exponential retries on queues and schedulers", () => {
    expect(DEFAULT_QUEUE_JOB_OPTIONS.attempts).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_QUEUE_JOB_OPTIONS.removeOnComplete).toBeTruthy();
    expect(DEFAULT_QUEUE_JOB_OPTIONS.removeOnFail).toBeTruthy();
    expect(SCHEDULER_JOB_OPTS.removeOnComplete).toBeTruthy();
    expect(SCHEDULER_JOB_OPTS.removeOnFail).toBeTruthy();
  });
});

describe("Calendar adapters: OAuth invalid_grant, timeouts, and pagination safety", () => {
  it("classifies Google OAuth 400 invalid_grant as AUTH_REVOKED (not UPSTREAM_UNAVAILABLE)", async () => {
    const adapter = new GoogleCalendarAdapter({
      clientId: "cid",
      clientSecret: "csec",
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: "invalid_grant", error_description: "Token revoked" }), {
          status: 400,
        }),
    });

    await expect(adapter.refreshAccessToken("revoked_token")).rejects.toMatchObject({
      name: "CalendarProviderError",
      code: "AUTH_REVOKED",
      isAuthOrGoneError: true,
    });
  });

  it("classifies Microsoft OAuth 400 invalid_grant as AUTH_REVOKED (not UPSTREAM_UNAVAILABLE)", async () => {
    const adapter = new MicrosoftGraphAdapter({
      clientId: "cid",
      clientSecret: "csec",
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: "invalid_grant", error_description: "Expired refresh" }), {
          status: 400,
        }),
    });

    await expect(adapter.refreshAccessToken("revoked_token")).rejects.toMatchObject({
      name: "CalendarProviderError",
      code: "AUTH_REVOKED",
      isAuthOrGoneError: true,
    });
  });

  it("aborts hung Google and Microsoft requests after timeoutMs with UPSTREAM_UNAVAILABLE", async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });

    const gAdapter = new GoogleCalendarAdapter({
      fetchImpl: hangingFetch,
      timeoutMs: 25,
    });
    await expect(gAdapter.fullReconcile(baseConn)).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof CalendarProviderError && err.code === "UPSTREAM_UNAVAILABLE",
    );

    const msAdapter = new MicrosoftGraphAdapter({
      fetchImpl: hangingFetch,
      timeoutMs: 25,
    });
    await expect(
      msAdapter.fullReconcile({ ...baseConn, provider: "MICROSOFT" }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof CalendarProviderError && err.code === "UPSTREAM_UNAVAILABLE",
    );
  });

  it("stops duplicate pagination loops in Google and Microsoft adapters and clears stale deltaLink on fullReconcile", async () => {
    const gLoopAdapter = new GoogleCalendarAdapter({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            items: [],
            nextPageToken: "stuck_token",
          }),
          { status: 200 },
        ),
    });

    await expect(gLoopAdapter.fullReconcile(baseConn)).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });

    const msLoopAdapter = new MicrosoftGraphAdapter({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            value: [],
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView/delta?page=1",
          }),
          { status: 200 },
        ),
    });

    await expect(
      msLoopAdapter.fullReconcile({ ...baseConn, provider: "MICROSOFT" }),
    ).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });

    const msNoDeltaLinkAdapter = new MicrosoftGraphAdapter({
      fetchImpl: async () =>
        new Response(JSON.stringify({ value: [] }), { status: 200 }),
    });
    const fullRes = await msNoDeltaLinkAdapter.fullReconcile({
      ...baseConn,
      provider: "MICROSOFT",
      syncCursor: "stale_delta_link",
    });
    expect(fullRes.nextCursor).toBeNull();
  });

  it("collectAffectedDates expands multi-day external blocks across all intermediate local dates", () => {
    const dates = new Set<string>();
    collectAffectedDates(
      new Date("2026-12-10T10:00:00.000Z"),
      new Date("2026-12-14T16:00:00.000Z"),
      "Europe/Amsterdam",
      dates,
    );
    expect([...dates].sort()).toEqual([
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
    ]);
  });
});
