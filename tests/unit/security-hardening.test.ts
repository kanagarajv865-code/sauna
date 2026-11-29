import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  auditProductionReadiness,
  buildApiNoStoreHeaders,
  buildContentSecurityPolicy,
  buildRateLimitHeaders,
  buildSecurityHeaders,
  createMemoryRateLimitStore,
  detectImageMagicMime,
  evaluateRateLimit,
  extractClientIp,
  parseEnv,
  redactSensitiveFields,
} from "@privesauna/shared";

const REPO_ROOT = path.resolve(__dirname, "../..");

function collectFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "dist") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

describe("Phase 10 — Security headers, CSP & API cache control", () => {
  it("builds strict security headers with HSTS only in production", () => {
    const devHeaders = buildSecurityHeaders({ isProduction: false });
    const prodHeaders = buildSecurityHeaders({ isProduction: true });

    const devMap = new Map(devHeaders.map((h) => [h.key, h.value]));
    const prodMap = new Map(prodHeaders.map((h) => [h.key, h.value]));

    expect(devMap.get("X-Frame-Options")).toBe("DENY");
    expect(devMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(devMap.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(devMap.get("X-DNS-Prefetch-Control")).toBe("off");
    expect(devMap.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(devMap.has("Strict-Transport-Security")).toBe(false);

    expect(prodMap.get("Strict-Transport-Security")).toContain("max-age=63072000");
    expect(prodMap.get("Strict-Transport-Security")).toContain("includeSubDomains");

    const prodCsp = buildContentSecurityPolicy({ isProduction: true });
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodCsp).toContain("upgrade-insecure-requests");
    expect(prodCsp).not.toContain("'unsafe-eval'");

    const devCsp = buildContentSecurityPolicy({ isProduction: false });
    expect(devCsp).not.toContain("upgrade-insecure-requests");
    expect(devCsp).toContain("'unsafe-eval'");

    const demoProdBuildCsp = buildContentSecurityPolicy({
      isProduction: false,
      allowDevEval: false,
    });
    expect(demoProdBuildCsp).not.toContain("upgrade-insecure-requests");
    expect(demoProdBuildCsp).not.toContain("'unsafe-eval'");
  });

  it("enforces no-store cache headers for API endpoints", () => {
    const apiHeaders = new Map(buildApiNoStoreHeaders().map((h) => [h.key, h.value]));
    expect(apiHeaders.get("Cache-Control")).toBe("no-store, max-age=0");
    expect(apiHeaders.get("Pragma")).toBe("no-cache");
  });
});

describe("Phase 10 — Upload magic-byte verification", () => {
  it("detects authentic JPEG, PNG, and WebP headers", () => {
    expect(detectImageMagicMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(
      detectImageMagicMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])),
    ).toBe("image/png");
    expect(
      detectImageMagicMime(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x12, 0x34, 0x56, 0x78, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe("image/webp");
  });

  it("rejects spoofed HTML, SVG, JS, and empty payloads", () => {
    const encoder = new TextEncoder();
    expect(detectImageMagicMime(encoder.encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageMagicMime(encoder.encode("<!DOCTYPE html><script>x</script>"))).toBeNull();
    expect(detectImageMagicMime(new Uint8Array([]))).toBeNull();
    expect(detectImageMagicMime(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe("Phase 10 — Rate limiting & client IP extraction", () => {
  it("enforces window limit, emits 429 headers, isolates keys, and resets after window", async () => {
    const store = createMemoryRateLimitStore();
    const t0 = 1_700_000_000_000;

    const r1 = await evaluateRateLimit({ store, key: "auth:1.2.3.4", limit: 2, windowMs: 60_000, nowMs: t0 });
    const r2 = await evaluateRateLimit({ store, key: "auth:1.2.3.4", limit: 2, windowMs: 60_000, nowMs: t0 + 100 });
    const r3 = await evaluateRateLimit({ store, key: "auth:1.2.3.4", limit: 2, windowMs: 60_000, nowMs: t0 + 200 });
    const otherIp = await evaluateRateLimit({ store, key: "auth:5.6.7.8", limit: 2, windowMs: 60_000, nowMs: t0 + 200 });

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
    expect(r3.retryAfterSec).toBe(60);
    expect(otherIp.allowed).toBe(true);

    const headers = buildRateLimitHeaders(r3);
    expect(headers["x-ratelimit-limit"]).toBe("2");
    expect(headers["x-ratelimit-remaining"]).toBe("0");
    expect(headers["retry-after"]).toBe("60");

    // Window expires -> allowed again
    const afterReset = await evaluateRateLimit({
      store,
      key: "auth:1.2.3.4",
      limit: 2,
      windowMs: 60_000,
      nowMs: t0 + 60_001,
    });
    expect(afterReset.allowed).toBe(true);
    expect(afterReset.remaining).toBe(1);
  });

  it("extracts and sanitizes client IPs safely", () => {
    expect(extractClientIp({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" })).toBe("203.0.113.10");
    expect(extractClientIp({ "x-real-ip": "2001:db8::1" })).toBe("2001:db8::1");
    expect(extractClientIp({ "x-forwarded-for": "bad<script>ip" })).toBe("badc");
    expect(extractClientIp({})).toBe("unknown");
  });
});

describe("Phase 10 — Production launch readiness audit & redaction", () => {
  it("flags local-dev defaults as NOT production-ready", () => {
    const devEnv = parseEnv({});
    const report = auditProductionReadiness(devEnv);

    expect(report.ready).toBe(false);
    const codes = new Set(report.errors.map((e) => e.code));
    expect(codes.has("WEAK_AUTH_SECRET")).toBe(true);
    expect(codes.has("MISSING_ENCRYPTION_KEY")).toBe(true);
    expect(codes.has("INSECURE_APP_URL")).toBe(true);
    expect(codes.has("LOCAL_DATABASE_IN_PROD")).toBe(true);
    expect(codes.has("LOCAL_REDIS_IN_PROD")).toBe(true);
    expect(codes.has("STUB_PAYMENTS_IN_PROD")).toBe(true);
    expect(codes.has("CONSOLE_EMAIL_IN_PROD")).toBe(true);
    expect(codes.has("LOCAL_STORAGE_IN_PROD")).toBe(true);
  });

  it("passes a complete hardened NL/EU production env configuration", () => {
    const validKey = Buffer.alloc(32, 7).toString("base64");
    const prodEnv = parseEnv({
      NODE_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://eigensauna.nl",
      BETTER_AUTH_URL: "https://eigensauna.nl",
      BETTER_AUTH_SECRET: "a".repeat(48),
      ENCRYPTION_KEY_BASE64: validKey,
      DATABASE_URL: "postgresql://app:pass@eu-central.neon.tech:5432/eigensauna?sslmode=require",
      REDIS_URL: "rediss://default:pass@eu-central.upstash.io:6379",
      PAYMENTS_PROVIDER: "mollie",
      MOLLIE_API_KEY: "live_examplekeyvalue1234567890",
      MOLLIE_WEBHOOK_URL: "https://eigensauna.nl/api/v1/webhooks/mollie",
      EMAIL_PROVIDER: "postmark",
      POSTMARK_SERVER_TOKEN: "pm-server-token-placeholder",
      STORAGE_PROVIDER: "r2",
      R2_ACCOUNT_ID: "r2-account-id",
      R2_BUCKET_NAME: "eigensauna-prod",
      R2_ACCESS_KEY_ID: "r2-access-key",
      R2_SECRET_ACCESS_KEY: "r2-secret-key",
      CALENDAR_PROVIDER_MODE: "live",
    });

    const report = auditProductionReadiness(prodEnv);
    expect(report.ready).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it("deeply redacts sensitive keys without mutating safe metadata", () => {
    const redacted = redactSensitiveFields({
      bookingId: "bk_123",
      partner: {
        ibanEnc: "v1:cipher",
        apiKey: "secret-val",
        name: "Spa Veluwe",
      },
      headers: {
        authorization: "Bearer xyz",
        cookie: "session=abc",
        "x-request-id": "req-1",
      },
    });

    expect(redacted.bookingId).toBe("bk_123");
    expect(redacted.partner.name).toBe("Spa Veluwe");
    expect(redacted.partner.ibanEnc).toBe("[REDACTED]");
    expect(redacted.partner.apiKey).toBe("[REDACTED]");
    expect(redacted.headers.authorization).toBe("[REDACTED]");
    expect(redacted.headers.cookie).toBe("[REDACTED]");
    expect(redacted.headers["x-request-id"]).toBe("req-1");
  });
});

describe("Phase 10 — Static codebase security guardrails", () => {
  it("enforces assertAdminAccess on every /api/v1/admin route", () => {
    const adminDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/admin");
    const routes = collectFiles(adminDir, (f) => f.endsWith("/route.ts"));
    expect(routes.length).toBeGreaterThanOrEqual(15);

    for (const routeFile of routes) {
      const content = fs.readFileSync(routeFile, "utf8");
      expect(content, `${path.relative(REPO_ROOT, routeFile)} must enforce assertAdminAccess`).toMatch(
        /assertAdminAccess/,
      );
    }
  });

  it("enforces authentication & tenant checks on every /api/v1/partner and /api/v1/me route", () => {
    const partnerDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/partner");
    const partnerRoutes = collectFiles(partnerDir, (f) => f.endsWith("/route.ts"));
    expect(partnerRoutes.length).toBeGreaterThanOrEqual(20);

    for (const routeFile of partnerRoutes) {
      const content = fs.readFileSync(routeFile, "utf8");
      expect(content, `${path.relative(REPO_ROOT, routeFile)} must check auth/tenant access`).toMatch(
        /resolvePartnerOrgAccess|assertPartnerOrgAccess|assertAuthenticated|getServerAuthPrincipal/,
      );
    }

    const meDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/me");
    const meRoutes = collectFiles(meDir, (f) => f.endsWith("/route.ts"));
    expect(meRoutes.length).toBeGreaterThanOrEqual(4);

    for (const routeFile of meRoutes) {
      const content = fs.readFileSync(routeFile, "utf8");
      expect(content, `${path.relative(REPO_ROOT, routeFile)} must enforce authentication`).toMatch(
        /assertAuthenticated|getServerAuthPrincipal/,
      );
    }
  });

  it("contains zero unsafe raw SQL calls and zero hardcoded live provider secrets", () => {
    const sourceFiles = [
      ...collectFiles(path.join(REPO_ROOT, "apps"), (f) => /\.(ts|tsx)$/.test(f)),
      ...collectFiles(path.join(REPO_ROOT, "packages"), (f) => /\.(ts|tsx)$/.test(f)),
    ];
    expect(sourceFiles.length).toBeGreaterThan(50);

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: "$queryRawUnsafe", regex: /\$queryRawUnsafe/ },
      { name: "$executeRawUnsafe", regex: /\$executeRawUnsafe/ },
      { name: "hardcoded Mollie live key", regex: /["'`]live_[A-Za-z0-9]{20,}["'`]/ },
      { name: "hardcoded Stripe live key", regex: /["'`]sk_live_[A-Za-z0-9]{16,}["'`]/ },
      { name: "hardcoded AWS access key", regex: /["'`]AKIA[0-9A-Z]{16}["'`]/ },
    ];

    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(content, `Forbidden ${pattern.name} found in ${path.relative(REPO_ROOT, file)}`).not.toMatch(
          pattern.regex,
        );
      }
    }
  });
});
