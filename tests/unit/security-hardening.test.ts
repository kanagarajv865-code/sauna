import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertHoldOwnership, verifySessionTokenHash } from "@privesauna/booking-engine";
import {
  auditProductionReadiness,
  buildApiContentSecurityPolicy,
  buildApiNoStoreHeaders,
  buildContentSecurityPolicy,
  buildRateLimitHeaders,
  buildSecurityHeaders,
  buildUploadResponseHeaders,
  buildUploadSecurityHeaders,
  createMemoryRateLimitStore,
  detectImageMagicMime,
  evaluateRateLimit,
  extractClientIp,
  generateCspNonce,
  isSafeMediaImageUrl,
  parseEnv,
  redactSensitiveFields,
  resolveSecurityHeaderOptionsFromEnv,
  sanitizeContentDispositionFilename,
  serializeJsonLd,
  shouldEnforceHttps,
  validateUploadedImageBytes,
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
    expect(devMap.get("X-Permitted-Cross-Domain-Policies")).toBe("none");
    expect(devMap.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(devMap.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(devMap.get("Origin-Agent-Cluster")).toBe("?1");
    expect(devMap.get("Permissions-Policy")).toContain("camera=()");
    expect(devMap.get("Permissions-Policy")).toContain("usb=()");
    expect(devMap.has("Strict-Transport-Security")).toBe(false);

    expect(prodMap.get("Strict-Transport-Security")).toContain("max-age=63072000");
    expect(prodMap.get("Strict-Transport-Security")).toContain("includeSubDomains");
    expect(prodMap.get("Strict-Transport-Security")).toContain("preload");

    const nonce = generateCspNonce();
    const prodCsp = buildContentSecurityPolicy({
      isProduction: true,
      nonce,
      mapsProvider: "maptiler",
      r2PublicBaseUrl: "https://media.eigensauna.nl/assets",
    });
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("frame-src 'none'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodCsp).toContain("form-action 'self'");
    expect(prodCsp).toContain("script-src-attr 'none'");
    expect(prodCsp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(prodCsp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(prodCsp).not.toMatch(/script-src[^;]*'unsafe-eval'/);
    expect(prodCsp).toContain("img-src 'self' data: blob: https://media.eigensauna.nl https://api.maptiler.com");
    expect(prodCsp).not.toMatch(/img-src[^;]*\bhttps:(?:\s|;|$)/);
    expect(prodCsp).toContain("connect-src 'self' https://api.maptiler.com");
    expect(prodCsp).not.toContain("https://api.mollie.com");
    expect(prodCsp).toContain("upgrade-insecure-requests");
    expect(prodCsp).not.toContain("'unsafe-eval'");

    const devCsp = buildContentSecurityPolicy({ isProduction: false, nonce });
    expect(devCsp).not.toContain("upgrade-insecure-requests");
    expect(devCsp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`);
    expect(devCsp).toContain("connect-src 'self' ws: wss:");

    const demoProdBuildCsp = buildContentSecurityPolicy({
      isProduction: false,
      allowDevEval: false,
    });
    expect(demoProdBuildCsp).not.toContain("upgrade-insecure-requests");
    expect(demoProdBuildCsp).not.toContain("'unsafe-eval'");
  });

  it("keeps DEMO_MODE and HTTP localhost working without HSTS or upgrade-insecure-requests", () => {
    const prodDemoOptions = resolveSecurityHeaderOptionsFromEnv({
      NODE_ENV: "production",
      DEMO_MODE: "true",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      MAPS_PROVIDER: "maptiler",
      R2_PUBLIC_BASE_URL: "https://media.eigensauna.nl",
    });

    expect(prodDemoOptions.demoMode).toBe(true);
    expect(prodDemoOptions.mapsProvider).toBe("stub");
    expect(prodDemoOptions.r2PublicBaseUrl).toBeUndefined();
    expect(shouldEnforceHttps(prodDemoOptions)).toBe(false);

    const demoHeaders = new Map(buildSecurityHeaders(prodDemoOptions).map((h) => [h.key, h.value]));
    expect(demoHeaders.has("Strict-Transport-Security")).toBe(false);

    const demoCsp = buildContentSecurityPolicy({ ...prodDemoOptions, nonce: generateCspNonce() });
    expect(demoCsp).not.toContain("upgrade-insecure-requests");
    expect(demoCsp).toContain("img-src 'self' data: blob:;");
    expect(demoCsp).toContain("connect-src 'self'");
    expect(demoCsp).not.toContain("https://api.maptiler.com");
    expect(demoCsp).not.toContain("https://media.eigensauna.nl");

    // Local HTTP production preview without DEMO_MODE must also skip HSTS/upgrade-insecure-requests
    expect(
      shouldEnforceHttps({
        isProduction: true,
        demoMode: false,
        appUrl: "http://localhost:3000",
      }),
    ).toBe(false);
    expect(
      shouldEnforceHttps({
        isProduction: true,
        demoMode: false,
        appUrl: "https://eigensauna.nl",
      }),
    ).toBe(true);
  });

  it("generates unique CSP nonces and rejects malformed nonces to prevent header injection", () => {
    const n1 = generateCspNonce();
    const n2 = generateCspNonce();
    expect(n1).not.toBe(n2);
    expect(n1.length).toBeGreaterThanOrEqual(22);

    const cspWithInjectedNonce = buildContentSecurityPolicy({
      isProduction: true,
      nonce: "abc'; script-src 'unsafe-inline",
    });
    expect(cspWithInjectedNonce).not.toContain("nonce-abc");
    expect(cspWithInjectedNonce).toContain("script-src 'self';");
  });

  it("enforces strict non-HTML CSP and no-store cache headers for API and upload endpoints", () => {
    const apiHeaders = new Map(buildApiNoStoreHeaders().map((h) => [h.key, h.value]));
    expect(apiHeaders.get("Content-Security-Policy")).toBe(buildApiContentSecurityPolicy());
    expect(apiHeaders.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(apiHeaders.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(apiHeaders.get("Cache-Control")).toBe("no-store, max-age=0");
    expect(apiHeaders.get("Pragma")).toBe("no-cache");

    const uploadSandboxHeaders = new Map(buildUploadResponseHeaders().map((h) => [h.key, h.value]));
    expect(uploadSandboxHeaders.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(uploadSandboxHeaders.get("X-Content-Type-Options")).toBe("nosniff");
    expect(uploadSandboxHeaders.get("Cross-Origin-Resource-Policy")).toBe("same-origin");

    const uploadHeaders = new Map(buildUploadSecurityHeaders().map((h) => [h.key, h.value]));
    expect(uploadHeaders.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(uploadHeaders.get("Content-Security-Policy")).toContain("img-src 'self'");
    expect(uploadHeaders.get("X-Content-Type-Options")).toBe("nosniff");
    expect(uploadHeaders.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  });

  it("safely escapes JSON-LD payloads and Content-Disposition filenames", () => {
    const malicious = {
      name: "Spa </script><script>alert(1)</script> & Co",
      note: "line\u2028sep\u2029end",
    };
    const serialized = serializeJsonLd(malicious);
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
    expect(serialized).not.toContain("&");
    expect(serialized).toContain("\\u003c/script\\u003e");
    expect(JSON.parse(serialized)).toEqual(malicious);

    expect(sanitizeContentDispositionFilename('../evil"\r\nX-Injected: 1.ics')).toBe(
      "evilX-Injected1.ics",
    );
    expect(sanitizeContentDispositionFilename("...", "fallback")).toBe("fallback");
  });
});

// Minimal valid 1x1 transparent PNG (with valid IHDR/IDAT/IEND CRC32 checksums)
const VALID_1X1_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function buildMinimalValidJpeg(width = 16, height = 16): Uint8Array {
  return Uint8Array.from([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // APP0 JFIF
    0xff, 0xc0, 0x00, 0x0b, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 0x01, 0x01, 0x11, 0x00, // SOF0
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, // SOS
    0x7f, 0xff, 0x00, 0x12, // entropy-coded data with stuffed 0xFF 0x00
    0xff, 0xd9, // EOI
  ]);
}

function buildMinimalValidWebpLossless(width = 32, height = 24): Uint8Array {
  const wMinus1 = (width - 1) & 0x3fff;
  const hMinus1 = (height - 1) & 0x3fff;
  const bits = wMinus1 | (hMinus1 << 14);
  const vp8lData = Uint8Array.from([
    0x2f, // VP8L signature
    bits & 0xff,
    (bits >>> 8) & 0xff,
    (bits >>> 16) & 0xff,
    (bits >>> 24) & 0xff,
    0x00, // payload byte (even chunk length = 6)
  ]);
  const riffSize = 4 + 8 + vp8lData.length;
  const out = new Uint8Array(8 + riffSize);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >>> 8) & 0xff;
  out[6] = (riffSize >>> 16) & 0xff;
  out[7] = (riffSize >>> 24) & 0xff;
  out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  out.set([0x56, 0x50, 0x38, 0x4c], 12); // VP8L
  out[16] = vp8lData.length;
  out.set(vp8lData, 20);
  return out;
}

describe("Phase 10 — Upload magic-byte & structural image verification", () => {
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

  it("rejects spoofed HTML, SVG, JS, invalid 4th JPEG marker, and truncated payloads", () => {
    const encoder = new TextEncoder();
    expect(detectImageMagicMime(encoder.encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageMagicMime(encoder.encode("<!DOCTYPE html><script>x</script>"))).toBeNull();
    expect(detectImageMagicMime(new Uint8Array([]))).toBeNull();
    expect(detectImageMagicMime(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectImageMagicMime(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    // JPEG SOI prefix followed by '<' (0x3c) from HTML/SVG polyglot
    expect(detectImageMagicMime(new Uint8Array([0xff, 0xd8, 0xff, 0x3c, 0x73, 0x76, 0x67]))).toBeNull();
  });

  it("validates authentic PNG, JPEG, and WebP containers and extracts dimensions", () => {
    const pngRes = validateUploadedImageBytes(VALID_1X1_PNG, { declaredMime: "IMAGE/PNG; charset=binary" });
    expect(pngRes).toEqual({
      ok: true,
      mimeType: "image/png",
      width: 1,
      height: 1,
      sizeBytes: VALID_1X1_PNG.length,
    });

    const jpegBytes = buildMinimalValidJpeg(320, 240);
    const jpegRes = validateUploadedImageBytes(jpegBytes, { declaredMime: "image/jpeg" });
    expect(jpegRes).toEqual({
      ok: true,
      mimeType: "image/jpeg",
      width: 320,
      height: 240,
      sizeBytes: jpegBytes.length,
    });

    const webpBytes = buildMinimalValidWebpLossless(64, 48);
    const webpRes = validateUploadedImageBytes(webpBytes, { declaredMime: "image/webp" });
    expect(webpRes).toEqual({
      ok: true,
      mimeType: "image/webp",
      width: 64,
      height: 48,
      sizeBytes: webpBytes.length,
    });
  });

  it("blocks header-only spoofing, appended polyglot payloads, CRC tampering, MIME mismatch, and decompression bombs", () => {
    const htmlPayload = new TextEncoder().encode("<script>alert(1)</script>");

    // Header-only magic bytes followed by HTML
    expect(
      validateUploadedImageBytes(
        Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...htmlPayload]),
        { declaredMime: "image/jpeg" },
      ),
    ).toEqual({ ok: false, reason: "INVALID_IMAGE_STRUCTURE" });

    // Valid PNG with trailing polyglot bytes appended after IEND
    expect(
      validateUploadedImageBytes(
        Uint8Array.from([...VALID_1X1_PNG, ...htmlPayload]),
        { declaredMime: "image/png" },
      ),
    ).toEqual({ ok: false, reason: "INVALID_IMAGE_STRUCTURE" });

    // Valid JPEG with trailing polyglot bytes appended after EOI (FF D9)
    expect(
      validateUploadedImageBytes(
        Uint8Array.from([...buildMinimalValidJpeg(), ...htmlPayload]),
        { declaredMime: "image/jpeg" },
      ),
    ).toEqual({ ok: false, reason: "INVALID_IMAGE_STRUCTURE" });

    // Valid WebP with trailing polyglot bytes past RIFF size
    expect(
      validateUploadedImageBytes(
        Uint8Array.from([...buildMinimalValidWebpLossless(), ...htmlPayload]),
        { declaredMime: "image/webp" },
      ),
    ).toEqual({ ok: false, reason: "INVALID_IMAGE_STRUCTURE" });

    // Corrupted PNG CRC32
    const tamperedPng = Uint8Array.from(VALID_1X1_PNG);
    tamperedPng[tamperedPng.length - 1] = tamperedPng[tamperedPng.length - 1]! ^ 0xff;
    expect(validateUploadedImageBytes(tamperedPng)).toEqual({
      ok: false,
      reason: "INVALID_IMAGE_STRUCTURE",
    });

    // MIME mismatch (real PNG declared as image/jpeg)
    expect(
      validateUploadedImageBytes(VALID_1X1_PNG, { declaredMime: "image/jpeg" }),
    ).toEqual({ ok: false, reason: "MIME_MISMATCH" });

    // Decompression bomb dimensions (> 8192 px)
    expect(
      validateUploadedImageBytes(buildMinimalValidJpeg(12000, 12000), { declaredMime: "image/jpeg" }),
    ).toEqual({ ok: false, reason: "INVALID_IMAGE_STRUCTURE" });

    // WebP VP8X header without any actual bitstream chunk
    const vp8xOnly = Uint8Array.from([
      0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, // RIFF + size 22
      0x57, 0x45, 0x42, 0x50, // WEBP
      0x56, 0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00, // VP8X len 10
      0x00, 0x00, 0x00, 0x00, 0x0f, 0x00, 0x00, 0x0f, 0x00, 0x00,
    ]);
    expect(validateUploadedImageBytes(vp8xOnly, { declaredMime: "image/webp" })).toEqual({
      ok: false,
      reason: "INVALID_IMAGE_STRUCTURE",
    });
  });

  it("validates partner cover/gallery image URLs against XSS, SVG data URIs, path traversal, and internal APIs", () => {
    expect(isSafeMediaImageUrl("/uploads/partner/org_123/1700000000-abcdef123456.webp")).toBe(true);
    expect(isSafeMediaImageUrl("https://cdn.eigensauna.nl/venues/veluwe-1.jpg")).toBe(true);

    const unsafeUrls = [
      "javascript:alert(1)",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "http://cdn.eigensauna.nl/photo.jpg",
      "//evil.example.com/photo.jpg",
      "/api/v1/partner/overview",
      "/uploads/partner/org_1/../../etc/passwd.jpg",
      "/uploads/partner/org_1/shell.svg",
      "https://user:pass@cdn.eigensauna.nl/photo.jpg",
      "https://localhost/photo.jpg",
      "https://169.254.169.254/latest/meta-data/",
      "https://postgres/photo.jpg",
      "https://cdn.eigensauna.nl:8443/photo.jpg",
    ];
    for (const url of unsafeUrls) {
      expect(isSafeMediaImageUrl(url), `Expected ${url} to be rejected`).toBe(false);
    }
  });
});

describe("Phase 10 — Rate limiting & client IP extraction", () => {
  it("enforces sliding window limit, prevents boundary bursts, emits 429 headers, and resets cleanly", async () => {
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

    // Sliding window: at t0 + 60_001, r1 expired but r2 (t0 + 100) is still active -> only 1 slot free
    const partialSlide = await evaluateRateLimit({
      store,
      key: "auth:1.2.3.4",
      limit: 2,
      windowMs: 60_000,
      nowMs: t0 + 60_001,
    });
    expect(partialSlide.allowed).toBe(true);
    expect(partialSlide.remaining).toBe(0);

    // Immediate extra request at t0 + 60_002 is rejected (no 2x boundary burst)
    const burstAttempt = await evaluateRateLimit({
      store,
      key: "auth:1.2.3.4",
      limit: 2,
      windowMs: 60_000,
      nowMs: t0 + 60_002,
    });
    expect(burstAttempt.allowed).toBe(false);

    // Full window passes after latest accepted timestamp -> fresh quota
    const afterReset = await evaluateRateLimit({
      store,
      key: "auth:1.2.3.4",
      limit: 2,
      windowMs: 60_000,
      nowMs: t0 + 120_002,
    });
    expect(afterReset.allowed).toBe(true);
    expect(afterReset.remaining).toBe(1);
  });

  it("resists memory-store eviction floods targeting actively blocked buckets", async () => {
    const store = createMemoryRateLimitStore(4);
    const t0 = 1_700_000_000_000;

    // Attacker exhausts auth limit (count = 3 hits)
    await evaluateRateLimit({ store, key: "auth:198.51.100.9", limit: 3, windowMs: 60_000, nowMs: t0 });
    await evaluateRateLimit({ store, key: "auth:198.51.100.9", limit: 3, windowMs: 60_000, nowMs: t0 + 10 });
    await evaluateRateLimit({ store, key: "auth:198.51.100.9", limit: 3, windowMs: 60_000, nowMs: t0 + 20 });

    // Flood 20 single-hit keys to overflow maxEntries=4
    for (let i = 0; i < 20; i += 1) {
      await evaluateRateLimit({ store, key: `noise:203.0.113.${i}`, limit: 10, windowMs: 60_000, nowMs: t0 + 30 + i });
    }

    // High-count attacker bucket must still be retained and blocked
    const stillBlocked = await evaluateRateLimit({
      store,
      key: "auth:198.51.100.9",
      limit: 3,
      windowMs: 60_000,
      nowMs: t0 + 100,
    });
    expect(stillBlocked.allowed).toBe(false);
  });

  it("extracts client IPs safely and resists X-Forwarded-For spoofing", () => {
    // Skips internal/private proxy hop on the right
    expect(extractClientIp({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" })).toBe("203.0.113.10");
    // Ignores client-spoofed leftmost IP in X-Forwarded-For
    expect(extractClientIp({ "x-forwarded-for": "1.1.1.1, 198.51.100.42" })).toBe("198.51.100.42");
    expect(extractClientIp({ "x-forwarded-for": "1.1.1.1, 198.51.100.42, 10.0.0.1" })).toBe("198.51.100.42");
    // Prefers edge-overwritten headers over X-Forwarded-For
    expect(
      extractClientIp({
        "x-forwarded-for": "1.1.1.1, 2.2.2.2",
        "cf-connecting-ip": "198.51.100.77",
      }),
    ).toBe("198.51.100.77");
    expect(extractClientIp({ "x-real-ip": "2001:DB8::1" })).toBe("2001:db8::1");
    // Normalizes IPv4-mapped IPv6 so callers cannot rotate representations
    expect(extractClientIp({ "x-real-ip": "::ffff:203.0.113.10" })).toBe("203.0.113.10");
    // Rejects injected / malformed values instead of producing partial tokens
    expect(extractClientIp({ "x-forwarded-for": "bad<script>ip" })).toBe("unknown");
    expect(extractClientIp({})).toBe("unknown");
  });
});

describe("Hold ownership authorization invariants", () => {
  it("blocks unauthenticated and cross-actor access to user-owned and guest-owned holds", () => {
    const token = "guest-session-secret-token-1234";
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    expect(verifySessionTokenHash(token, tokenHash)).toBe(true);
    expect(verifySessionTokenHash("wrong-session-token", tokenHash)).toBe(false);
    expect(verifySessionTokenHash(null, tokenHash)).toBe(false);

    // User-owned hold
    const userHold = { userId: "user-a", sessionTokenHash: null };
    expect(() =>
      assertHoldOwnership({ hold: userHold, actorUserId: "user-a", sessionToken: null }),
    ).not.toThrow();
    expect(() =>
      assertHoldOwnership({ hold: userHold, actorUserId: null, sessionToken: null }),
    ).toThrow(/reserveringshold/i);
    expect(() =>
      assertHoldOwnership({ hold: userHold, actorUserId: "user-b", sessionToken: null }),
    ).toThrow(/reserveringshold/i);

    // Guest-owned hold
    const guestHold = { userId: null, sessionTokenHash: tokenHash };
    expect(() =>
      assertHoldOwnership({ hold: guestHold, actorUserId: null, sessionToken: token }),
    ).not.toThrow();
    // Guest who logs in mid-checkout with matching sessionToken is still authorized
    expect(() =>
      assertHoldOwnership({ hold: guestHold, actorUserId: "user-a", sessionToken: token }),
    ).not.toThrow();
    // Missing sessionToken or wrong user without token must be rejected
    expect(() =>
      assertHoldOwnership({ hold: guestHold, actorUserId: null, sessionToken: null }),
    ).toThrow(/Ongeldige sessie/i);
    expect(() =>
      assertHoldOwnership({ hold: guestHold, actorUserId: "user-attacker", sessionToken: null }),
    ).toThrow(/Ongeldige sessie/i);
    expect(() =>
      assertHoldOwnership({ hold: guestHold, actorUserId: null, sessionToken: "wrong-token" }),
    ).toThrow(/Ongeldige sessie/i);

    // Unowned internal fixture hold remains allowed
    expect(() =>
      assertHoldOwnership({
        hold: { userId: null, sessionTokenHash: null },
        actorUserId: null,
        sessionToken: null,
      }),
    ).not.toThrow();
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
  it("enforces role-scoped admin access on every /api/v1/admin route", () => {
    const adminDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/admin");
    const routes = collectFiles(adminDir, (f) => f.endsWith("/route.ts"));
    expect(routes.length).toBeGreaterThanOrEqual(16);

    for (const routeFile of routes) {
      const content = fs.readFileSync(routeFile, "utf8");
      const rel = path.relative(REPO_ROOT, routeFile);
      const handlers = content.match(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
      expect(handlers.length, `${rel} must export at least one HTTP handler`).toBeGreaterThanOrEqual(1);
      const adminAssertions = content.match(/assertAdmin(Route)?Access\s*\(/g) ?? [];
      expect(
        adminAssertions.length,
        `${rel} must enforce assertAdminAccess or assertAdminRouteAccess in every exported HTTP handler`,
      ).toBeGreaterThanOrEqual(handlers.length);
      if (!rel.endsWith("admin/overview/route.ts")) {
        expect(
          content,
          `${rel} must enforce role-scoped assertAdminRouteAccess with explicit ADMIN_*_ROLES`,
        ).toMatch(/assertAdminRouteAccess/);
        expect(content, `${rel} must specify explicit ADMIN_*_ROLES`).toMatch(/ADMIN_[A-Z_]+_ROLES/);
      }
    }
  });

  it("enforces concrete authz assertions on every /api/v1/partner and /api/v1/me route", () => {
    const partnerDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/partner");
    const partnerRoutes = collectFiles(partnerDir, (f) => f.endsWith("/route.ts"));
    expect(partnerRoutes.length).toBeGreaterThanOrEqual(20);

    for (const routeFile of partnerRoutes) {
      const content = fs.readFileSync(routeFile, "utf8");
      const rel = path.relative(REPO_ROOT, routeFile);
      expect(content, `${rel} must enforce a concrete partner/auth guard`).toMatch(
        /resolvePartnerOrgAccess|assertPartnerOrgAccess|assertAnyPartnerAccess|assertAuthenticated|listPartnerOrganizationsForPrincipal|getPartnerOrganizationForPrincipal/,
      );
    }

    const meDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/me");
    const meRoutes = collectFiles(meDir, (f) => f.endsWith("/route.ts"));
    expect(meRoutes.length).toBeGreaterThanOrEqual(4);

    for (const routeFile of meRoutes) {
      const content = fs.readFileSync(routeFile, "utf8");
      const rel = path.relative(REPO_ROOT, routeFile);
      expect(content, `${rel} must enforce assertAuthenticated`).toMatch(/assertAuthenticated/);
    }
  });

  it("accounts for every single /api/v1 route with an explicit authz policy", () => {
    const apiV1Dir = path.join(REPO_ROOT, "apps/web/src/app/api/v1");
    const allRoutes = collectFiles(apiV1Dir, (f) => f.endsWith("/route.ts"));
    expect(allRoutes.length).toBeGreaterThanOrEqual(65);

    const authzGuardedRoutes = new Set([
      "holds/route.ts",
      "holds/[holdId]/route.ts",
      "bookings/route.ts",
      "bookings/[id]/route.ts",
      "bookings/[id]/payments/route.ts",
      "bookings/[id]/cancel/route.ts",
      "bookings/[id]/reschedule/route.ts",
      "payments/stub/simulate/route.ts",
      "reviews/route.ts",
      "vouchers/route.ts",
      "referrals/route.ts",
    ]);

    const webhookOrTokenRoutes = new Set([
      "webhooks/mollie/route.ts",
      "webhooks/calendars/google/route.ts",
      "webhooks/calendars/microsoft/route.ts",
      "ical/suites/[token]/route.ts",
    ]);

    const intentionallyPublicRoutes = new Set([
      "health/route.ts",
      "locations/route.ts",
      "locations/[slug]/route.ts",
      "suites/[suiteId]/availability/route.ts",
      "suites/[suiteId]/quote/route.ts",
      "promos/validate/route.ts",
      "newsletter/route.ts",
      "uploads/partner/[orgId]/[fileName]/route.ts",
    ]);

    for (const routeFile of allRoutes) {
      const relFromV1 = path.relative(apiV1Dir, routeFile).replaceAll("\\", "/");
      if (
        relFromV1.startsWith("admin/") ||
        relFromV1.startsWith("partner/") ||
        relFromV1.startsWith("me/")
      ) {
        continue;
      }

      const content = fs.readFileSync(routeFile, "utf8");
      if (authzGuardedRoutes.has(relFromV1)) {
        expect(
          content,
          `api/v1/${relFromV1} must enforce an explicit authz guard`,
        ).toMatch(
          /assertAuthenticated|assertAdminAccess|assertSessionOrAuth|assertHoldRouteAccess|assertBookingRouteAccess/,
        );
      } else if (webhookOrTokenRoutes.has(relFromV1)) {
        expect(
          content,
          `api/v1/${relFromV1} must verify webhook signature/provider or opaque token hash`,
        ).toMatch(/verifyWebhookRequest|reconcileProviderPayment|hashOpaqueToken/);
      } else {
        expect(
          intentionallyPublicRoutes.has(relFromV1),
          `Unclassified /api/v1 route found: api/v1/${relFromV1} — add an authz guard or classify explicitly`,
        ).toBe(true);
      }
    }
  });

  it("authenticates partner uploads before parsing multipart formData", () => {
    const uploadRoutePath = path.join(
      REPO_ROOT,
      "apps/web/src/app/api/v1/partner/uploads/route.ts",
    );
    const content = fs.readFileSync(uploadRoutePath, "utf8");
    const authAssertIdx = content.indexOf("assertAnyPartnerAccess");
    const formDataIdx = content.indexOf("request.formData()");
    expect(authAssertIdx).toBeGreaterThan(-1);
    expect(formDataIdx).toBeGreaterThan(-1);
    expect(authAssertIdx).toBeLessThan(formDataIdx);
    expect(content).toContain("validateUploadedImageBytes");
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

  it("never passes raw JSON.stringify directly into dangerouslySetInnerHTML", () => {
    const webSourceFiles = collectFiles(
      path.join(REPO_ROOT, "apps/web/src"),
      (f) => /\.(ts|tsx)$/.test(f),
    );
    for (const file of webSourceFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(
        content,
        `Use serializeJsonLd() instead of raw JSON.stringify in dangerouslySetInnerHTML (${path.relative(REPO_ROOT, file)})`,
      ).not.toMatch(/dangerouslySetInnerHTML=\{\{\s*__html:\s*JSON\.stringify\(/);
    }

    const middlewareContent = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/middleware.ts"),
      "utf8",
    );
    expect(middlewareContent).toContain("generateCspNonce");
    expect(middlewareContent).toContain("buildContentSecurityPolicy");
    expect(middlewareContent).toContain("Strict-Transport-Security");
  });

  it("enforces rate limiting across all public, auth, booking, payment, webhook, and sensitive mutation routes", () => {
    const requiredRateLimitedRoutes = [
      "apps/web/src/app/api/auth/[...all]/route.ts",
      "apps/web/src/app/api/v1/holds/route.ts",
      "apps/web/src/app/api/v1/holds/[holdId]/route.ts",
      "apps/web/src/app/api/v1/bookings/route.ts",
      "apps/web/src/app/api/v1/bookings/[id]/route.ts",
      "apps/web/src/app/api/v1/bookings/[id]/payments/route.ts",
      "apps/web/src/app/api/v1/bookings/[id]/cancel/route.ts",
      "apps/web/src/app/api/v1/bookings/[id]/reschedule/route.ts",
      "apps/web/src/app/api/v1/payments/stub/simulate/route.ts",
      "apps/web/src/app/api/v1/vouchers/route.ts",
      "apps/web/src/app/api/v1/promos/validate/route.ts",
      "apps/web/src/app/api/v1/referrals/route.ts",
      "apps/web/src/app/api/v1/newsletter/route.ts",
      "apps/web/src/app/api/v1/reviews/route.ts",
      "apps/web/src/app/api/v1/locations/route.ts",
      "apps/web/src/app/api/v1/locations/[slug]/route.ts",
      "apps/web/src/app/api/v1/suites/[suiteId]/availability/route.ts",
      "apps/web/src/app/api/v1/suites/[suiteId]/quote/route.ts",
      "apps/web/src/app/api/v1/ical/suites/[token]/route.ts",
      "apps/web/src/app/api/v1/health/route.ts",
      "apps/web/src/app/api/v1/webhooks/mollie/route.ts",
      "apps/web/src/app/api/v1/webhooks/calendars/google/route.ts",
      "apps/web/src/app/api/v1/webhooks/calendars/microsoft/route.ts",
      "apps/web/src/app/api/v1/me/export/route.ts",
      "apps/web/src/app/api/v1/me/delete/route.ts",
      "apps/web/src/app/api/v1/partner/onboarding/route.ts",
      "apps/web/src/app/api/v1/partner/staff/route.ts",
      "apps/web/src/app/api/v1/partner/uploads/route.ts",
      "apps/web/src/app/api/v1/partner/locations/route.ts",
      "apps/web/src/app/api/v1/partner/bookings/[bookingId]/route.ts",
      "apps/web/src/app/api/v1/partner/reviews/[reviewId]/reply/route.ts",
      "apps/web/src/app/api/v1/partner/calendars/[connectionId]/sync/route.ts",
      "apps/web/src/app/api/v1/partner/suites/[suiteId]/calendars/route.ts",
      "apps/web/src/app/api/v1/partner/calendars/oauth/[provider]/start/route.ts",
      "apps/web/src/app/api/v1/partner/calendars/oauth/[provider]/callback/route.ts",
      "apps/web/src/app/api/v1/admin/notifications/route.ts",
      "apps/web/src/app/api/v1/admin/bookings/[bookingId]/refunds/route.ts",
      "apps/web/src/app/api/v1/admin/payouts/route.ts",
      "apps/web/src/app/api/v1/admin/calendars/outbox/[jobId]/replay/route.ts",
    ];

    for (const relPath of requiredRateLimitedRoutes) {
      const content = fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
      expect(content, `${relPath} must enforce rate limiting`).toMatch(
        /enforceRateLimit|enforceRateLimits|checkRequestRateLimit/,
      );
    }

    // Guardrail: sandbox gift voucher minting must never be enabled in live payment mode
    const vouchersRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/vouchers/route.ts"),
      "utf8",
    );
    expect(vouchersRoute).toMatch(/PAYMENTS_PROVIDER\s*!==\s*"stub"/);

    // Guardrail: active concurrent hold cap must be enforced on HTTP hold creation
    const holdsRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/holds/route.ts"),
      "utf8",
    );
    expect(holdsRoute).toMatch(/MAX_ACTIVE_HOLDS_PER_ACTOR/);
  });
});
