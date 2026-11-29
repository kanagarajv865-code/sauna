import type { AppEnv } from "./env";

export interface HttpHeaderEntry {
  key: string;
  value: string;
}

export function buildContentSecurityPolicy(options: {
  isProduction: boolean;
  allowDevEval?: boolean;
}): string {
  const allowDevEval = options.allowDevEval ?? !options.isProduction;
  const scriptSrc = allowDevEval
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    scriptSrc,
    "connect-src 'self' https://api.mollie.com https://api.maptiler.com",
  ];

  if (options.isProduction) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

export function buildSecurityHeaders(options: {
  isProduction: boolean;
  allowDevEval?: boolean;
}): HttpHeaderEntry[] {
  const headers: HttpHeaderEntry[] = [
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(self), payment=(self)",
    },
    { key: "X-DNS-Prefetch-Control", value: "off" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];

  if (options.isProduction) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}

export function buildApiNoStoreHeaders(): HttpHeaderEntry[] {
  return [
    { key: "Cache-Control", value: "no-store, max-age=0" },
    { key: "Pragma", value: "no-cache" },
  ];
}

export type SupportedImageMime = "image/jpeg" | "image/png" | "image/webp";

/**
 * Verifies real binary magic bytes so spoofed Content-Type headers
 * (e.g., HTML/SVG/JS uploaded as image/jpeg) are rejected.
 */
export function detectImageMagicMime(bytes: Uint8Array): SupportedImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "image/webp";
  }

  return null;
}

export function extractClientIp(
  headers: Headers | Record<string, string | string[] | undefined>,
): string {
  const readHeader = (name: string): string | null => {
    if (typeof (headers as Headers).get === "function") {
      return (headers as Headers).get(name);
    }
    const record = headers as Record<string, string | string[] | undefined>;
    const raw = record[name] ?? record[name.toLowerCase()];
    if (Array.isArray(raw)) {
      return raw[0] ?? null;
    }
    return raw ?? null;
  };

  const forwarded = readHeader("x-forwarded-for");
  const candidate =
    forwarded?.split(",")[0]?.trim() ||
    readHeader("x-real-ip")?.trim() ||
    readHeader("cf-connecting-ip")?.trim() ||
    "unknown";

  const sanitized = candidate.replace(/[^a-fA-F0-9:.]/g, "").slice(0, 64);
  return sanitized.length > 0 ? sanitized : "unknown";
}

export interface RateLimitCounterResult {
  count: number;
  resetAtMs: number;
}

export interface RateLimitStore {
  increment(key: string, windowMs: number, nowMs: number): Promise<RateLimitCounterResult>;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
}

export function createMemoryRateLimitStore(maxEntries = 10_000): RateLimitStore {
  const buckets = new Map<string, { count: number; resetAtMs: number }>();

  return {
    async increment(key: string, windowMs: number, nowMs: number): Promise<RateLimitCounterResult> {
      const existing = buckets.get(key);
      if (!existing || existing.resetAtMs <= nowMs) {
        if (buckets.size >= maxEntries) {
          for (const [entryKey, entry] of buckets.entries()) {
            if (entry.resetAtMs <= nowMs) {
              buckets.delete(entryKey);
            }
          }
          if (buckets.size >= maxEntries) {
            const oldestKey = buckets.keys().next().value;
            if (oldestKey !== undefined) {
              buckets.delete(oldestKey);
            }
          }
        }
        const resetAtMs = nowMs + windowMs;
        buckets.set(key, { count: 1, resetAtMs });
        return { count: 1, resetAtMs };
      }

      existing.count += 1;
      return { count: existing.count, resetAtMs: existing.resetAtMs };
    },
  };
}

export async function evaluateRateLimit(input: {
  store: RateLimitStore;
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): Promise<RateLimitDecision> {
  const nowMs = input.nowMs ?? Date.now();
  const { count, resetAtMs } = await input.store.increment(input.key, input.windowMs, nowMs);
  const allowed = count <= input.limit;
  const remaining = Math.max(0, input.limit - count);
  const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

  return {
    allowed,
    limit: input.limit,
    remaining,
    resetAtMs,
    retryAfterSec,
  };
}

export function buildRateLimitHeaders(decision: RateLimitDecision): Record<string, string> {
  const headers: Record<string, string> = {
    "x-ratelimit-limit": String(decision.limit),
    "x-ratelimit-remaining": String(decision.remaining),
    "x-ratelimit-reset": String(Math.ceil(decision.resetAtMs / 1000)),
  };
  if (!decision.allowed) {
    headers["retry-after"] = String(decision.retryAfterSec);
  }
  return headers;
}

export interface ReadinessFinding {
  code: string;
  field: string;
  message: string;
}

export interface ProductionReadinessReport {
  ready: boolean;
  errors: ReadinessFinding[];
  warnings: ReadinessFinding[];
}

function isLocalhostLike(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes("localhost") ||
    lower.includes("127.0.0.1") ||
    lower.includes("::1") ||
    lower.includes("@postgres:") ||
    lower.includes("//redis:")
  );
}

/**
 * Validates production launch configuration invariants without ever exposing
 * raw secret values. Designed for CI/deployment preflight gates and ops checks.
 */
export function auditProductionReadiness(env: AppEnv): ProductionReadinessReport {
  const errors: ReadinessFinding[] = [];
  const warnings: ReadinessFinding[] = [];

  if (
    env.BETTER_AUTH_SECRET.includes("local-dev-only") ||
    env.BETTER_AUTH_SECRET.includes("change-me") ||
    env.BETTER_AUTH_SECRET.length < 32
  ) {
    errors.push({
      code: "WEAK_AUTH_SECRET",
      field: "BETTER_AUTH_SECRET",
      message: "BETTER_AUTH_SECRET must be a random high-entropy secret (>= 32 chars).",
    });
  }

  if (!env.ENCRYPTION_KEY_BASE64) {
    errors.push({
      code: "MISSING_ENCRYPTION_KEY",
      field: "ENCRYPTION_KEY_BASE64",
      message: "ENCRYPTION_KEY_BASE64 (32-byte base64) is required for IBAN/OAuth encryption.",
    });
  } else {
    const decoded = Buffer.from(env.ENCRYPTION_KEY_BASE64, "base64");
    if (decoded.length !== 32) {
      errors.push({
        code: "INVALID_ENCRYPTION_KEY",
        field: "ENCRYPTION_KEY_BASE64",
        message: "ENCRYPTION_KEY_BASE64 must decode to exactly 32 bytes for AES-256-GCM.",
      });
    }
  }

  if (!env.NEXT_PUBLIC_APP_URL.startsWith("https://") || isLocalhostLike(env.NEXT_PUBLIC_APP_URL)) {
    errors.push({
      code: "INSECURE_APP_URL",
      field: "NEXT_PUBLIC_APP_URL",
      message: "NEXT_PUBLIC_APP_URL must use a public HTTPS origin in production.",
    });
  }

  if (!env.BETTER_AUTH_URL.startsWith("https://") || isLocalhostLike(env.BETTER_AUTH_URL)) {
    errors.push({
      code: "INSECURE_AUTH_URL",
      field: "BETTER_AUTH_URL",
      message: "BETTER_AUTH_URL must use a public HTTPS origin in production.",
    });
  }

  if (isLocalhostLike(env.DATABASE_URL)) {
    errors.push({
      code: "LOCAL_DATABASE_IN_PROD",
      field: "DATABASE_URL",
      message: "DATABASE_URL must point to managed EU PostgreSQL, not localhost.",
    });
  }

  if (isLocalhostLike(env.REDIS_URL)) {
    errors.push({
      code: "LOCAL_REDIS_IN_PROD",
      field: "REDIS_URL",
      message: "REDIS_URL must point to managed EU Redis, not localhost.",
    });
  }

  if (env.PAYMENTS_PROVIDER === "stub") {
    errors.push({
      code: "STUB_PAYMENTS_IN_PROD",
      field: "PAYMENTS_PROVIDER",
      message: "PAYMENTS_PROVIDER=stub must be switched to mollie before launch.",
    });
  } else {
    if (!env.MOLLIE_API_KEY) {
      errors.push({
        code: "MISSING_MOLLIE_API_KEY",
        field: "MOLLIE_API_KEY",
        message: "MOLLIE_API_KEY is required when PAYMENTS_PROVIDER=mollie.",
      });
    } else if (env.NODE_ENV === "production" && !env.MOLLIE_API_KEY.startsWith("live_")) {
      warnings.push({
        code: "TEST_MOLLIE_KEY_IN_PROD",
        field: "MOLLIE_API_KEY",
        message: "MOLLIE_API_KEY does not start with live_; verify staging vs live launch.",
      });
    }

    if (
      !env.MOLLIE_WEBHOOK_URL ||
      !env.MOLLIE_WEBHOOK_URL.startsWith("https://") ||
      isLocalhostLike(env.MOLLIE_WEBHOOK_URL)
    ) {
      errors.push({
        code: "INVALID_MOLLIE_WEBHOOK_URL",
        field: "MOLLIE_WEBHOOK_URL",
        message: "MOLLIE_WEBHOOK_URL must be a publicly reachable HTTPS endpoint.",
      });
    }
  }

  if (env.EMAIL_PROVIDER === "console") {
    errors.push({
      code: "CONSOLE_EMAIL_IN_PROD",
      field: "EMAIL_PROVIDER",
      message: "EMAIL_PROVIDER=console must be switched to postmark or resend before launch.",
    });
  } else if (env.EMAIL_PROVIDER === "postmark" && !env.POSTMARK_SERVER_TOKEN) {
    errors.push({
      code: "MISSING_POSTMARK_TOKEN",
      field: "POSTMARK_SERVER_TOKEN",
      message: "POSTMARK_SERVER_TOKEN is required when EMAIL_PROVIDER=postmark.",
    });
  } else if (env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY) {
    errors.push({
      code: "MISSING_RESEND_KEY",
      field: "RESEND_API_KEY",
      message: "RESEND_API_KEY is required when EMAIL_PROVIDER=resend.",
    });
  }

  if (env.STORAGE_PROVIDER === "local") {
    errors.push({
      code: "LOCAL_STORAGE_IN_PROD",
      field: "STORAGE_PROVIDER",
      message: "STORAGE_PROVIDER=local must be switched to r2 before production launch.",
    });
  } else if (
    !env.R2_BUCKET_NAME ||
    !env.R2_ACCOUNT_ID ||
    !env.R2_ACCESS_KEY_ID ||
    !env.R2_SECRET_ACCESS_KEY
  ) {
    errors.push({
      code: "INCOMPLETE_R2_CONFIG",
      field: "STORAGE_PROVIDER",
      message: "R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY are required.",
    });
  }

  if (env.CALENDAR_PROVIDER_MODE === "stub") {
    warnings.push({
      code: "STUB_CALENDAR_MODE",
      field: "CALENDAR_PROVIDER_MODE",
      message: "CALENDAR_PROVIDER_MODE=stub; enable live mode once Google/Microsoft OAuth is verified.",
    });
  }

  return {
    ready: errors.length === 0,
    errors,
    warnings,
  };
}

const SENSITIVE_KEY_PATTERN =
  /(secret|password|passwd|token|iban|authorization|cookie|apikey|api_key|privatekey|private_key)/i;

export function redactSensitiveFields<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveFields(item)) as unknown as T;
  }

  if (value instanceof Date) {
    return value;
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = "[REDACTED]";
    } else {
      out[key] = redactSensitiveFields(entry);
    }
  }

  return out as T;
}
