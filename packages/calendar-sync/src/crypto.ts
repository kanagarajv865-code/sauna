import crypto from "node:crypto";
import { ApiError, parseEnv, type AppEnv } from "@privesauna/shared";

const AES_ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const VERSION_PREFIX = "v1";

/**
 * Derives a 32-byte AES-256 key from `ENCRYPTION_KEY_BASE64` (preferred),
 * or deterministically via SHA-256 from `BETTER_AUTH_SECRET` in local dev/test.
 * Production deployments MUST supply an explicit 32-byte `ENCRYPTION_KEY_BASE64`.
 */
export function resolveVaultKey(
  env: Pick<AppEnv, "NODE_ENV" | "ENCRYPTION_KEY_BASE64" | "BETTER_AUTH_SECRET"> = parseEnv(),
): Buffer {
  if (env.ENCRYPTION_KEY_BASE64) {
    const decoded = Buffer.from(env.ENCRYPTION_KEY_BASE64, "base64");
    if (decoded.length === 32) {
      return decoded;
    }
    // Accept 64-char hex fallback if operator supplied hex instead of base64
    if (/^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY_BASE64)) {
      return Buffer.from(env.ENCRYPTION_KEY_BASE64, "hex");
    }
    throw new ApiError(
      500,
      "ENCRYPTION_CONFIG_ERROR",
      "ENCRYPTION_KEY_BASE64 must decode to exactly 32 bytes for AES-256-GCM.",
    );
  }

  if (env.NODE_ENV === "production") {
    throw new ApiError(
      500,
      "ENCRYPTION_CONFIG_ERROR",
      "ENCRYPTION_KEY_BASE64 is required in production.",
    );
  }

  return crypto
    .createHash("sha256")
    .update(`eigensauna:vault:v1:${env.BETTER_AUTH_SECRET}`)
    .digest();
}

/**
 * Encrypts sensitive strings (OAuth access/refresh tokens, private iCal URLs, webhook secrets)
 * using AES-256-GCM with a random 96-bit IV and optional AAD context binding.
 * Format: `v1.<iv_b64url>.<tag_b64url>.<ciphertext_b64url>`
 */
export function encryptSecret(
  plaintext: string,
  options?: { key?: Buffer; aad?: string },
): string {
  const key = options?.key ?? resolveVaultKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  if (options?.aad) {
    cipher.setAAD(Buffer.from(options.aad, "utf8"));
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION_PREFIX,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptSecret(
  encoded: string,
  options?: { key?: Buffer; aad?: string },
): string {
  const parts = encoded.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new ApiError(500, "VAULT_DECRYPT_FAILED", "Invalid encrypted secret envelope format.");
  }

  const key = options?.key ?? resolveVaultKey();
  const iv = Buffer.from(parts[1]!, "base64url");
  const authTag = Buffer.from(parts[2]!, "base64url");
  const ciphertext = Buffer.from(parts[3]!, "base64url");

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new ApiError(500, "VAULT_DECRYPT_FAILED", "Corrupted encrypted secret metadata.");
  }

  try {
    const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    if (options?.aad) {
      decipher.setAAD(Buffer.from(options.aad, "utf8"));
    }
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new ApiError(500, "VAULT_DECRYPT_FAILED", "Failed to authenticate or decrypt secret.");
  }
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateOpaqueSecret(byteLength = 24): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Signs a short-lived OAuth state payload (HMAC-SHA256) to prevent CSRF and state tampering.
 */
export function signOAuthState<T extends Record<string, unknown>>(
  payload: T,
  options?: { key?: Buffer; ttlMs?: number; now?: Date },
): string {
  const key = options?.key ?? resolveVaultKey();
  const nowMs = (options?.now ?? new Date()).getTime();
  const exp = nowMs + (options?.ttlMs ?? 15 * 60_000);
  const body = Buffer.from(JSON.stringify({ ...payload, exp }), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyOAuthState<T extends Record<string, unknown>>(
  state: string,
  options?: { key?: Buffer; now?: Date },
): T {
  const parts = state.split(".");
  if (parts.length !== 2) {
    throw new ApiError(400, "INVALID_OAUTH_STATE", "Ongeldige OAuth-state parameter.");
  }
  const [body, sig] = parts as [string, string];
  const key = options?.key ?? resolveVaultKey();
  const expectedSig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  if (!timingSafeEqualString(sig, expectedSig)) {
    throw new ApiError(400, "INVALID_OAUTH_STATE", "OAuth-state handtekening ongeldig.");
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "INVALID_OAUTH_STATE", "OAuth-state payload kon niet worden gelezen.");
  }

  const nowMs = (options?.now ?? new Date()).getTime();
  if (typeof parsed.exp !== "number" || parsed.exp < nowMs) {
    throw new ApiError(400, "EXPIRED_OAUTH_STATE", "OAuth-sessie is verlopen. Probeer opnieuw.");
  }

  return parsed as T;
}
