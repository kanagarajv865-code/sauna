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

export function buildUploadResponseHeaders(): HttpHeaderEntry[] {
  return [
    { key: "Content-Security-Policy", value: "default-src 'none'; sandbox" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
  ];
}

export type SupportedImageMime = "image/jpeg" | "image/png" | "image/webp";

export const DEFAULT_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const DEFAULT_IMAGE_MAX_DIMENSION = 8_192;
export const DEFAULT_IMAGE_MAX_PIXELS = 33_554_432; // 32 MP

function isValidJpegInitialMarker(marker: number): boolean {
  return (
    (marker >= 0xe0 && marker <= 0xef) || // APP0-APP15 (JFIF, Exif, ICC, etc.)
    marker === 0xdb || // DQT
    (marker >= 0xc0 && marker <= 0xc3) || // SOF0-SOF3
    marker === 0xc4 || // DHT
    marker === 0xdd || // DRI
    marker === 0xfe // COM
  );
}

/**
 * Verifies real binary magic bytes so spoofed Content-Type headers
 * (e.g., HTML/SVG/JS uploaded as image/jpeg) are rejected.
 */
export function detectImageMagicMime(bytes: Uint8Array): SupportedImageMime | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    isValidJpegInitialMarker(bytes[3]!)
  ) {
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

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
    0
  );
}

function areValidDimensions(
  width: number,
  height: number,
  maxDimension: number,
  maxPixels: number,
): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= maxDimension &&
    height <= maxDimension &&
    width * height <= maxPixels
  );
}

function validatePngStructure(
  bytes: Uint8Array,
  maxDimension: number,
  maxPixels: number,
): { width: number; height: number } | null {
  let offset = 8;
  let width = 0;
  let height = 0;
  let sawIhdr = false;
  let sawIdat = false;

  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    if (length > bytes.length - offset - 12) {
      return null;
    }

    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const crcOffset = dataEnd;

    let type = "";
    for (let i = 0; i < 4; i++) {
      const ch = bytes[typeStart + i]!;
      const isAlpha = (ch >= 0x41 && ch <= 0x5a) || (ch >= 0x61 && ch <= 0x7a);
      if (!isAlpha) return null;
      type += String.fromCharCode(ch);
    }

    const expectedCrc = readUint32BE(bytes, crcOffset);
    const actualCrc = computeCrc32(bytes, typeStart, dataEnd);
    if (expectedCrc !== actualCrc) {
      return null;
    }

    if (!sawIhdr) {
      if (type !== "IHDR" || length !== 13) {
        return null;
      }
      width = readUint32BE(bytes, dataStart);
      height = readUint32BE(bytes, dataStart + 4);
      if (!areValidDimensions(width, height, maxDimension, maxPixels)) {
        return null;
      }
      sawIhdr = true;
    } else if (type === "IHDR") {
      return null;
    } else if (type === "IDAT") {
      if (length > 0) {
        sawIdat = true;
      }
    } else if (type === "IEND") {
      if (length !== 0 || !sawIdat) {
        return null;
      }
      // Reject any trailing bytes appended after IEND (prevents PNG polyglots)
      return crcOffset + 4 === bytes.length ? { width, height } : null;
    }

    offset = crcOffset + 4;
  }

  return null;
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function validateJpegStructure(
  bytes: Uint8Array,
  maxDimension: number,
  maxPixels: number,
): { width: number; height: number } | null {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  let width = 0;
  let height = 0;
  let sawSof = false;
  let sawSos = false;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) {
      return null;
    }

    const marker = bytes[offset]!;
    offset += 1;

    if (marker === 0x00 || marker === 0xd8) {
      return null;
    }

    if (marker === 0xd9) {
      // EOI must follow at least one SOF + SOS and have zero trailing bytes
      if (!sawSof || !sawSos || offset !== bytes.length) {
        return null;
      }
      return { width, height };
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) {
      return null;
    }
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) {
      return null;
    }

    if (isJpegSofMarker(marker)) {
      if (segmentLength < 8) {
        return null;
      }
      const precision = bytes[offset + 2]!;
      const sofHeight = readUint16BE(bytes, offset + 3);
      const sofWidth = readUint16BE(bytes, offset + 5);
      const components = bytes[offset + 7]!;
      if (
        (precision !== 8 && precision !== 12 && precision !== 16) ||
        components < 1 ||
        components > 4 ||
        segmentLength !== 8 + 3 * components ||
        !areValidDimensions(sofWidth, sofHeight, maxDimension, maxPixels)
      ) {
        return null;
      }
      width = sofWidth;
      height = sofHeight;
      sawSof = true;
    }

    offset += segmentLength;

    if (marker === 0xda) {
      if (!sawSof) {
        return null;
      }
      sawSos = true;

      // Scan entropy-coded data until the next real JPEG marker
      let foundNextMarker = false;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const markerPrefixStart = offset;
        while (offset < bytes.length && bytes[offset] === 0xff) {
          offset += 1;
        }
        if (offset >= bytes.length) {
          return null;
        }
        const nextByte = bytes[offset]!;
        if (nextByte === 0x00 || (nextByte >= 0xd0 && nextByte <= 0xd7)) {
          offset += 1;
          continue;
        }
        offset = markerPrefixStart;
        foundNextMarker = true;
        break;
      }

      if (!foundNextMarker) {
        return null;
      }
    }
  }

  return null;
}

function validateWebpStructure(
  bytes: Uint8Array,
  maxDimension: number,
  maxPixels: number,
): { width: number; height: number } | null {
  if (bytes.length < 20) {
    return null;
  }

  const riffSize = readUint32LE(bytes, 4);
  // Exact RIFF size match rejects both truncated WebP files and appended polyglot payloads
  if (riffSize < 12 || riffSize + 8 !== bytes.length) {
    return null;
  }

  let offset = 12;
  let width = 0;
  let height = 0;
  let sawDimensions = false;
  let sawBitstream = false;

  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) {
      return null;
    }

    const fourCC = String.fromCharCode(
      bytes[offset]!,
      bytes[offset + 1]!,
      bytes[offset + 2]!,
      bytes[offset + 3]!,
    );
    const chunkSize = readUint32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const paddedSize = chunkSize + (chunkSize & 1);
    if (dataStart + chunkSize > bytes.length || dataStart + paddedSize > bytes.length) {
      return null;
    }

    if (fourCC === "VP8 ") {
      if (chunkSize < 10) return null;
      const isKeyframe = (bytes[dataStart]! & 0x01) === 0;
      const hasStartCode =
        bytes[dataStart + 3] === 0x9d &&
        bytes[dataStart + 4] === 0x01 &&
        bytes[dataStart + 5] === 0x2a;
      if (!isKeyframe || !hasStartCode) return null;
      if (!sawDimensions) {
        width = (bytes[dataStart + 6]! | (bytes[dataStart + 7]! << 8)) & 0x3fff;
        height = (bytes[dataStart + 8]! | (bytes[dataStart + 9]! << 8)) & 0x3fff;
        sawDimensions = true;
      }
      sawBitstream = true;
    } else if (fourCC === "VP8L") {
      if (chunkSize < 5 || bytes[dataStart] !== 0x2f) return null;
      if (!sawDimensions) {
        const bits = readUint32LE(bytes, dataStart + 1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >>> 14) & 0x3fff) + 1;
        sawDimensions = true;
      }
      sawBitstream = true;
    } else if (fourCC === "VP8X") {
      if (chunkSize !== 10 || sawDimensions) return null;
      width =
        (bytes[dataStart + 4]! | (bytes[dataStart + 5]! << 8) | (bytes[dataStart + 6]! << 16)) + 1;
      height =
        (bytes[dataStart + 7]! | (bytes[dataStart + 8]! << 8) | (bytes[dataStart + 9]! << 16)) + 1;
      sawDimensions = true;
    } else if (fourCC === "ANMF" && chunkSize >= 16) {
      sawBitstream = true;
    }

    offset = dataStart + paddedSize;
  }

  if (!sawDimensions || !sawBitstream || !areValidDimensions(width, height, maxDimension, maxPixels)) {
    return null;
  }

  return { width, height };
}

export type ImageValidationFailureReason =
  | "EMPTY_OR_TOO_LARGE"
  | "UNSUPPORTED_MAGIC_BYTES"
  | "MIME_MISMATCH"
  | "INVALID_IMAGE_STRUCTURE";

export type ValidateUploadedImageResult =
  | {
      ok: true;
      mimeType: SupportedImageMime;
      width: number;
      height: number;
      sizeBytes: number;
    }
  | {
      ok: false;
      reason: ImageValidationFailureReason;
    };

/**
 * Performs strict magic-byte, MIME-consistency, container structure, dimension-bound,
 * and trailing-polyglot validation for uploaded JPEG, PNG, and WebP images.
 */
export function validateUploadedImageBytes(
  bytes: Uint8Array,
  options?: {
    declaredMime?: string | null;
    maxBytes?: number;
    maxDimension?: number;
    maxPixels?: number;
  },
): ValidateUploadedImageResult {
  const maxBytes = options?.maxBytes ?? DEFAULT_IMAGE_MAX_BYTES;
  const maxDimension = options?.maxDimension ?? DEFAULT_IMAGE_MAX_DIMENSION;
  const maxPixels = options?.maxPixels ?? DEFAULT_IMAGE_MAX_PIXELS;

  if (bytes.length <= 0 || bytes.length > maxBytes) {
    return { ok: false, reason: "EMPTY_OR_TOO_LARGE" };
  }

  const detectedMime = detectImageMagicMime(bytes);
  if (!detectedMime) {
    return { ok: false, reason: "UNSUPPORTED_MAGIC_BYTES" };
  }

  const normalizedDeclared = options?.declaredMime
    ? options.declaredMime.split(";")[0]?.trim().toLowerCase() ?? ""
    : "";
  if (normalizedDeclared && normalizedDeclared !== detectedMime) {
    return { ok: false, reason: "MIME_MISMATCH" };
  }

  let dims: { width: number; height: number } | null = null;
  if (detectedMime === "image/png") {
    dims = validatePngStructure(bytes, maxDimension, maxPixels);
  } else if (detectedMime === "image/jpeg") {
    dims = validateJpegStructure(bytes, maxDimension, maxPixels);
  } else if (detectedMime === "image/webp") {
    dims = validateWebpStructure(bytes, maxDimension, maxPixels);
  }

  if (!dims) {
    return { ok: false, reason: "INVALID_IMAGE_STRUCTURE" };
  }

  return {
    ok: true,
    mimeType: detectedMime,
    width: dims.width,
    height: dims.height,
    sizeBytes: bytes.length,
  };
}

const LOCAL_PARTNER_UPLOAD_PATH_RE =
  /^\/uploads\/partner\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i;

function isPrivateOrLiteralIpHostname(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (
    !normalized ||
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized.endsWith(".arpa") ||
    normalized.endsWith(".localdomain")
  ) {
    return true;
  }

  // Reject bare IPv6 literals or single-label internal hostnames (e.g. postgres, redis, metadata)
  if (normalized.includes(":") || !normalized.includes(".")) {
    return true;
  }

  // Reject raw IPv4 literals in user-supplied image URLs
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(normalized)) {
    return true;
  }

  return false;
}

function hasControlOrInvalidUrlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

/**
 * Validates partner-supplied cover/gallery image URLs to block XSS (`javascript:`, `data:image/svg+xml`),
 * internal API GET-CSRF paths (`/api/...`), path traversal, and insecure/internal hosts.
 */
export function isSafeMediaImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500 || hasControlOrInvalidUrlChars(trimmed) || /\s/.test(trimmed)) {
    return false;
  }

  if (trimmed.startsWith("/")) {
    if (trimmed.includes("..")) {
      return false;
    }
    return LOCAL_PARTNER_UPLOAD_PATH_RE.test(trimmed);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") {
    return false;
  }

  if (parsed.username || parsed.password) {
    return false;
  }

  if (parsed.port && parsed.port !== "443") {
    return false;
  }

  if (isPrivateOrLiteralIpHostname(parsed.hostname)) {
    return false;
  }

  return true;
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

  if (env.DEMO_MODE) {
    errors.push({
      code: "DEMO_MODE_ENABLED",
      field: "DEMO_MODE",
      message: "DEMO_MODE must be disabled in production.",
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
