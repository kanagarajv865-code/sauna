import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getSwitchoverStatus, parseEnv } from "@privesauna/shared";
import { createCalendarAdapter } from "@privesauna/calendar-sync";
import { createEmailAdapter } from "@privesauna/notifications";
import { createPaymentProvider, createStorageAdapter } from "@privesauna/payments";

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
  it("forces all external adapters to safe local mocks when DEMO_MODE=true", async () => {
    const env = parseEnv({
      DEMO_MODE: "true",
      PAYMENTS_PROVIDER: "mollie",
      MOLLIE_API_KEY: "live_should_never_be_used_in_demo",
      EMAIL_PROVIDER: "postmark",
      POSTMARK_SERVER_TOKEN: "pm_should_never_be_used_in_demo",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_BASE_URL: "https://media.eigensauna.nl",
      MAPS_PROVIDER: "maptiler",
      CALENDAR_PROVIDER_MODE: "live",
    });

    const status = getSwitchoverStatus(env);
    expect(status.demoMode).toBe(true);
    expect(status.paymentsProvider).toBe("stub");
    expect(status.emailProvider).toBe("console");
    expect(status.storageProvider).toBe("local");
    expect(status.mapsProvider).toBe("stub");
    expect(status.calendarProviderMode).toBe("stub");

    expect(createPaymentProvider(env).provider).toBe("stub");
    expect(createEmailAdapter(env).provider).toBe("console");
    expect(createStorageAdapter(env).provider).toBe("local");
    expect(createCalendarAdapter("GOOGLE", env).accessMode).toBe("READ_WRITE");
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
    expect(status.calendarProviderMode).toBe("stub");
    expect(parsedRaw.MOLLIE_API_KEY).toBe("");
    expect(parsedRaw.POSTMARK_SERVER_TOKEN).toBe("");
    expect(parsedRaw.RESEND_API_KEY).toBe("");
    expect(parsedRaw.GOOGLE_CLIENT_ID).toBe("");
    expect(parsedRaw.MICROSOFT_CLIENT_ID).toBe("");
  });

  it("provides Windows primary scripts, POSIX companions, and cross-platform runner", () => {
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
    expect(ps1).toContain("http://localhost:3000/partner");
    expect(ps1).toContain("http://localhost:3000/admin");
    expect(ps1).toContain("klant@example.local");
    expect(ps1).toContain("partner-alpha@example.local");
    expect(ps1).toContain("admin@example.local");
    expect(ps1).toContain("DEMO_MODE");

    const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
    expect(readme).toContain("## Review locally on Windows");
    expect(readme).toContain("pnpm demo");
    expect(readme).toContain("demo-up.cmd");
    expect(readme).toContain("demo-down.cmd");
  });
});
