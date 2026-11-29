import { describe, expect, it } from "vitest";
import { getSwitchoverStatus, parseEnv } from "@privesauna/shared";
import { resolveBookingPolicy } from "@privesauna/booking-engine";
import { createCalendarAdapter } from "@privesauna/calendar-sync";
import { createEmailAdapter } from "@privesauna/notifications";
import { createPaymentProvider, createStorageAdapter } from "@privesauna/payments";
import { parseRedisConnectionOptions } from "../../apps/worker/src/queues";

describe("Env-driven switchover adapters", () => {
  it("defaults safely to local/sandbox adapters with approved Phase 1 booking defaults", () => {
    const env = parseEnv({});
    const status = getSwitchoverStatus(env);

    expect(status.databaseMode).toBe("local");
    expect(status.redisMode).toBe("local");
    expect(status.paymentsProvider).toBe("stub");
    expect(status.emailProvider).toBe("console");
    expect(status.storageProvider).toBe("local");
    expect(status.mapsProvider).toBe("stub");
    expect(status.calendarProviderMode).toBe("stub");
    expect(status.analyticsProvider).toBe("stub");

    const policy = resolveBookingPolicy(env);
    expect(policy).toEqual({
      holdTtlMins: 12,
      holdMaxTtlMins: 15,
      defaultCleaningBufferMins: 30,
      defaultSlotGranularityMins: 30,
      calendarStalenessThresholdMins: 30,
    });
  });

  it("switches to remote database/redis and R2 storage purely via env vars", async () => {
    const env = parseEnv({
      DATABASE_URL: "postgresql://postgres:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
      REDIS_URL: "rediss://default:secret@redis.eu.railway.internal:6379",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_BASE_URL: "https://media.eigensauna.nl",
    });

    const status = getSwitchoverStatus(env);
    expect(status.databaseMode).toBe("remote");
    expect(status.redisMode).toBe("remote");
    expect(status.storageProvider).toBe("r2");

    const storage = createStorageAdapter(env);
    expect(storage.provider).toBe("r2");
    expect(storage.getPublicUrl("suites/demo.jpg")).toBe(
      "https://media.eigensauna.nl/suites/demo.jpg",
    );

    const redisOpts = parseRedisConnectionOptions(env.REDIS_URL);
    expect("tls" in redisOpts).toBe(true);
  });

  it("uses non-destructive stub adapters locally for payments, email, and calendars", async () => {
    const env = parseEnv({});

    const payments = createPaymentProvider(env);
    const checkout = await payments.createPayment({
      amountCents: 14900,
      description: "Test reservering",
      redirectUrl: "http://localhost:3000/status",
      webhookUrl: null,
      idempotencyKey: "bk_test:idem_1",
      metadata: { bookingId: "bk_test" },
    });
    expect(payments.provider).toBe("stub");
    expect(checkout.status).toBe("open");

    const email = createEmailAdapter(env);
    const sent = await email.send({
      to: "klant@example.local",
      subject: "Test",
      text: "Local stub test",
    });
    expect(sent.provider).toBe("console");
    expect(sent.suppressed).toBe(true);

    const googleCal = createCalendarAdapter("GOOGLE", env);
    expect(googleCal.accessMode).toBe("READ_WRITE");
    const ical = createCalendarAdapter("ICAL", env);
    expect(ical.accessMode).toBe("READ_ONLY");
  });
});
