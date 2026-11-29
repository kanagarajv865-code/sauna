const LOCAL_PARTNER_UPLOAD_PATH_RE =
  /^\/(?:api\/v1\/)?uploads\/partner\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i;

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

export function isLocalPartnerUploadUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  return !trimmed.includes("..") && LOCAL_PARTNER_UPLOAD_PATH_RE.test(trimmed);
}
