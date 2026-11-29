import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  auditProductionReadiness,
  getSwitchoverStatus,
  isDemoModeEnabled,
  parseEnv,
} from "@privesauna/shared";
import { evaluateCancellationRefund } from "@privesauna/booking-engine";
import { createCalendarAdapter } from "@privesauna/calendar-sync";
import { createEmailAdapter } from "@privesauna/notifications";
import {
  StubPaymentProvider,
  computeBookingLedger,
  createPaymentProvider,
  createStorageAdapter,
} from "@privesauna/payments";
import {
  buildSeedBookingFinancials,
  buildSeedCancellationPolicySnapshot,
  isValidCancellationPolicySnapshot,
} from "../../packages/db/prisma/seed-helpers";

const repoRoot = path.resolve(process.cwd());

function parseDotEnvFile(filePath: string): Record<string, string> {
  const raw = fs.readFileSync(filePath, "utf8");
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

describe("Local Windows & cross-platform demo mode", () => {
  it("forces all external adapters (including analytics) to safe local mocks when DEMO_MODE=true", async () => {
    const env = parseEnv({
      DEMO_MODE: "true",
      PAYMENTS_PROVIDER: "mollie",
      MOLLIE_API_KEY: "live_should_never_be_used_in_demo",
      MOLLIE_WEBHOOK_URL: "https://eigensauna.nl/api/v1/webhooks/mollie",
      EMAIL_PROVIDER: "postmark",
      POSTMARK_SERVER_TOKEN: "pm_should_never_be_used_in_demo",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_BASE_URL: "https://media.eigensauna.nl",
      MAPS_PROVIDER: "maptiler",
      ANALYTICS_PROVIDER: "ga4",
      CALENDAR_PROVIDER_MODE: "live",
      ANALYTICS_PROVIDER: "ga4",
    });

    const status = getSwitchoverStatus(env);
    expect(status.demoMode).toBe(true);
    expect(status.paymentsProvider).toBe("stub");
    expect(env.MOLLIE_API_KEY).toBeUndefined();
    expect(env.MOLLIE_WEBHOOK_URL).toBeUndefined();
    expect(status.emailProvider).toBe("console");
    expect(status.storageProvider).toBe("local");
    expect(status.mapsProvider).toBe("stub");
    expect(status.analyticsProvider).toBe("stub");
    expect(status.calendarProviderMode).toBe("stub");
    expect(status.analyticsProvider).toBe("stub");

    expect(createPaymentProvider(env).provider).toBe("stub");
    expect(
      createPaymentProvider({
        DEMO_MODE: true,
        PAYMENTS_PROVIDER: "mollie",
        MOLLIE_API_KEY: "live_should_never_be_used_in_demo",
      }).provider,
    ).toBe("stub");
    expect(createEmailAdapter(env).provider).toBe("console");
    expect(createStorageAdapter(env).provider).toBe("local");
    expect(createCalendarAdapter("GOOGLE", env).accessMode).toBe("READ_WRITE");

    const readiness = auditProductionReadiness(env);
    expect(readiness.ready).toBe(false);
    expect(readiness.errors.some((e) => e.code === "DEMO_MODE_ENABLED")).toBe(true);
  });

  it("normalizes DEMO_MODE flags consistently in ConsoleEmailAdapter", async () => {
    expect(isDemoModeEnabled("TRUE")).toBe(true);
    expect(isDemoModeEnabled(" yes ")).toBe(true);
    expect(isDemoModeEnabled("1")).toBe(true);
    expect(isDemoModeEnabled("false")).toBe(false);
    expect(isDemoModeEnabled(undefined)).toBe(false);

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const adapter = createEmailAdapter(parseEnv({ DEMO_MODE: "YES" }));
      await adapter.send({
        to: "klant@example.local",
        subject: "Demo bevestiging",
        text: "Hallo",
      });
      expect(infoSpy).toHaveBeenCalledTimes(1);
    } finally {
      infoSpy.mockRestore();
    }
  });

  it("hydrates persisted/seeded stub payments without overwriting live in-memory state", async () => {
    const stub = new StubPaymentProvider();

    // Simulates a seeded booking payment (e.g. tr_demo_es-demo-1001) not created in this process
    stub.hydratePayment({
      id: "tr_demo_es-demo-1001",
      status: "paid",
      amountCents: 13_800,
      method: "ideal",
      metadata: { bookingId: "dev_booking_utrecht_upcoming" },
    });

    const refund = await stub.createRefund({
      paymentId: "tr_demo_es-demo-1001",
      amountCents: 6_900,
      description: "Demo partial refund",
      idempotencyKey: "refund-1",
    });
    expect(refund.status).toBe("refunded");
    expect(refund.amountCents).toBe(6_900);

    // Re-hydrating must not reset an existing payment in memory
    stub.hydratePayment({
      id: "tr_demo_es-demo-1001",
      status: "open",
      amountCents: 13_800,
    });
    expect((await stub.getPayment("tr_demo_es-demo-1001")).status).toBe("paid");

    // Over-refunding beyond remaining capacity is still rejected
    await expect(
      stub.createRefund({
        paymentId: "tr_demo_es-demo-1001",
        amountCents: 7_000,
        description: "Too much",
        idempotencyKey: "refund-2",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Hydrating with pre-existing refundedCents enforces remaining capacity
    stub.hydratePayment({
      id: "tr_demo_partial",
      status: "paid",
      amountCents: 10_000,
      refundedCents: 8_000,
    });
    await expect(
      stub.createRefund({
        paymentId: "tr_demo_partial",
        amountCents: 3_000,
        description: "Exceeds remaining",
        idempotencyKey: "refund-3",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("commits a complete .env.demo template with DEMO_MODE=true and zero external secrets", () => {
    const envDemoPath = path.join(repoRoot, ".env.demo");
    expect(fs.existsSync(envDemoPath)).toBe(true);

    const parsedRaw = parseDotEnvFile(envDemoPath);
    const env = parseEnv(parsedRaw);
    const status = getSwitchoverStatus(env);

    expect(status.demoMode).toBe(true);
    expect(status.databaseMode).toBe("local");
    expect(status.redisMode).toBe("local");
    expect(status.paymentsProvider).toBe("stub");
    expect(status.emailProvider).toBe("console");
    expect(status.storageProvider).toBe("local");
    expect(status.mapsProvider).toBe("stub");
    expect(status.analyticsProvider).toBe("stub");
    expect(status.calendarProviderMode).toBe("stub");
    expect(parsedRaw.MOLLIE_API_KEY).toBe("");
    expect(parsedRaw.POSTMARK_SERVER_TOKEN).toBe("");
    expect(parsedRaw.RESEND_API_KEY).toBe("");
    expect(parsedRaw.GOOGLE_CLIENT_ID).toBe("");
    expect(parsedRaw.MICROSOFT_CLIENT_ID).toBe("");
  });

  it("provides hardened Windows primary scripts, POSIX companions, and cross-platform runner", () => {
    const requiredFiles = [
      "scripts/demo-up.ps1",
      "scripts/demo-up.cmd",
      "scripts/demo-down.ps1",
      "scripts/demo-down.cmd",
      "scripts/demo-up.sh",
      "scripts/demo-down.sh",
      "scripts/demo-runner.mjs",
      "packages/db/scripts/run-with-env.mjs",
    ];
    for (const relPath of requiredFiles) {
      const fullPath = path.join(repoRoot, relPath);
      expect(fs.existsSync(fullPath), `Missing ${relPath}`).toBe(true);
    }

    const ps1 = fs.readFileSync(path.join(repoRoot, "scripts/demo-up.ps1"), "utf8");
    expect(ps1).toContain("$PSNativeCommandUseErrorActionPreference = $false");
    expect(ps1).toContain("ValueFromRemainingArguments");
    expect(ps1).toContain('"--check"');
    expect(ps1).toContain("pg_isready -h 127.0.0.1");
    expect(ps1).not.toMatch(/\*>\s*\$null|2>\$null/);
    expect(ps1).toContain("http://localhost:3000/partner");
    expect(ps1).toContain("http://localhost:3000/admin");
    expect(ps1).toContain("klant@example.local");
    expect(ps1).toContain("partner-alpha@example.local");
    expect(ps1).toContain("admin@example.local");
    expect(ps1).toContain("DEMO_MODE");

    const downPs1 = fs.readFileSync(path.join(repoRoot, "scripts/demo-down.ps1"), "utf8");
    expect(downPs1).toContain("$PSNativeCommandUseErrorActionPreference = $false");
    expect(downPs1).toContain('"--volumes"');

    const compose = fs.readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8");
    expect(compose).toContain("pg_isready -h 127.0.0.1");

    const runWithEnv = fs.readFileSync(
      path.join(repoRoot, "packages/db/scripts/run-with-env.mjs"),
      "utf8",
    );
    expect(runWithEnv).not.toContain('!process.env.DATABASE_URL');
    expect(runWithEnv).not.toContain('shell: process.platform === "win32"');

    const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
    expect(readme).toContain("## Review locally on Windows");
    expect(readme).toContain("pnpm demo");
    expect(readme).toContain("demo-up.cmd");
    expect(readme).toContain("demo-down.cmd");
  });

  it("computes balanced seed booking financials and valid cancellation policies", () => {
    const cases = [
      { baseWithGuestsTotalCents: 11_900, extrasCents: 1_900 },
      { baseWithGuestsTotalCents: 22_400, extrasCents: 2_450 },
      { baseWithGuestsTotalCents: 11_900, extrasCents: 0 },
    ];

    for (const c of cases) {
      const f = buildSeedBookingFinancials(c);
      expect(f.subtotalCents + f.vatCents).toBe(f.totalCents);
      expect(f.partnerNetCents + f.commissionCents + f.vatCents).toBe(f.totalCents);

      // Must satisfy computeBookingLedger without throwing an imbalance error
      const ledger = computeBookingLedger({
        subtotalCents: f.subtotalCents,
        vatCents: f.vatCents,
        totalCents: f.totalCents,
        commissionRateBps: f.commissionRateBps,
      });
      expect(ledger.commissionCents).toBe(f.commissionCents);
      expect(ledger.partnerNetCents).toBe(f.partnerNetCents);
    }

    const moderate = buildSeedCancellationPolicySnapshot("MODERATE");
    expect(isValidCancellationPolicySnapshot(moderate)).toBe(true);
    expect(isValidCancellationPolicySnapshot({ type: "MODERATE", summary: "legacy" })).toBe(false);

    const now = new Date("2026-12-01T10:00:00.000Z");
    const inThreeDays = new Date("2026-12-04T14:00:00.000Z");
    const decision = evaluateCancellationRefund({
      policy: moderate,
      totalCents: 13_800,
      guestStartUtc: inThreeDays,
      cancelledBy: "CUSTOMER",
      now,
    });
    expect(decision.tier).toBe("FULL");
    expect(decision.refundableCents).toBe(13_800);

    // Static check: seed.ts casts tstzrange inputs to timestamptz and seeds settlement records
    const seedSrc = fs.readFileSync(path.join(repoRoot, "packages/db/prisma/seed.ts"), "utf8");
    expect(seedSrc).toContain("tstzrange(${effectiveStartUtc}::timestamptz, ${effectiveEndUtc}::timestamptz, '[)')");
    expect(seedSrc).toContain("payoutLineItem");
    expect(seedSrc).toContain("invoice_sequences");
  });
});
