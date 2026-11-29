import {
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  parseEnv,
  type AuthPrincipal,
  type PartnerMemberRole,
  type PartnerMembershipSummary,
} from "@privesauna/shared";

const LOCAL_MEDIA_SENTINEL_ORIGIN = "https://tenant-media.invalid";
const SAFE_UPLOAD_FILENAME_RE = /^[a-zA-Z0-9._-]{1,128}$/;

function resolveTrustedMediaOrigins(extraOrigins?: readonly string[]): Set<string> {
  const origins = new Set<string>();
  const env = parseEnv();
  const candidates = [env.NEXT_PUBLIC_APP_URL, env.R2_PUBLIC_BASE_URL, ...(extraOrigins ?? [])];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.origin && parsed.origin !== "null") {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed optional config entries
    }
  }
  return origins;
}

function hasControlOrInvalidChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

function decodePathFully(rawPathname: string): string {
  let current = rawPathname;
  for (let pass = 0; pass < 3; pass += 1) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
    }
    if (decoded === current) {
      break;
    }
    current = decoded;
  }
  if (current.includes("%") || hasControlOrInvalidChars(current)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
  }
  return current;
}

export function resolvePartnerOrgAccess(
  principal: AuthPrincipal | null | undefined,
  requestedOrgId?: string | null,
  allowedRoles?: readonly PartnerMemberRole[],
): PartnerMembershipSummary {
  if (requestedOrgId && requestedOrgId.trim().length > 0) {
    return assertPartnerOrgAccess(principal, requestedOrgId.trim(), allowedRoles);
  }
  const active = assertAnyPartnerAccess(principal);
  const first = active[0]!;
  return assertPartnerOrgAccess(principal, first.partnerOrgId, allowedRoles);
}

export function sanitizePartnerOrgDir(partnerOrgId: string): string {
  const safe = partnerOrgId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safe) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige partnerorganisatie-id.");
  }
  return safe;
}

/**
 * Validates partner media URLs (coverImageUrl, gallery entries) against unsafe schemes,
 * origin spoofing, path traversal/encoding bypasses, and cross-tenant
 * `/uploads/partner/<otherOrg>/...` or `/api/v1/uploads/partner/<otherOrg>/...` references.
 */
export function assertSafeTenantMediaUrl(
  url: string | null | undefined,
  partnerOrgId: string,
  options?: { trustedOrigins?: readonly string[] },
): void {
  if (!url) return;
  const trimmed = url.trim();
  if (!trimmed) return;

  if (hasControlOrInvalidChars(trimmed) || /\s/.test(trimmed)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
  }

  const safeOrgDir = sanitizePartnerOrgDir(partnerOrgId);
  const trustedOrigins = resolveTrustedMediaOrigins(options?.trustedOrigins);
  const isRelative = trimmed.startsWith("/");

  let parsed: URL;
  if (isRelative) {
    if (trimmed.startsWith("//")) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
    }
    try {
      parsed = new URL(trimmed, LOCAL_MEDIA_SENTINEL_ORIGIN);
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
    }
    if (parsed.origin !== LOCAL_MEDIA_SENTINEL_ORIGIN) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
    }
  } else {
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
    }
    if (parsed.username || parsed.password || parsed.origin === "null") {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
    }
    const isTrustedOrigin = trustedOrigins.has(parsed.origin);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isTrustedOrigin)) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Alleen https- of eigen relatieve afbeeldings-URL's zijn toegestaan.",
      );
    }
  }

  // Inspect raw path before URL normalization collapses dot segments or percent-encoding hides them.
  const rawPathPortion = isRelative
    ? trimmed.split(/[?#]/, 1)[0] ?? ""
    : (() => {
        const schemeEnd = trimmed.indexOf("://");
        const pathStart = schemeEnd === -1 ? -1 : trimmed.indexOf("/", schemeEnd + 3);
        return pathStart === -1 ? "/" : (trimmed.slice(pathStart).split(/[?#]/, 1)[0] ?? "/");
      })();

  const decodedRawPath = decodePathFully(rawPathPortion);
  const decodedParsedPath = decodePathFully(parsed.pathname);

  const rawSegments = decodedRawPath.split("/").slice(1);
  if (rawSegments.some((segment) => segment === "." || segment === "..")) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige afbeeldings-URL.");
  }

  const normalizedSegments = decodedParsedPath.split("/").filter(Boolean);
  const lowerSegments = normalizedSegments.map((segment) => segment.toLowerCase());

  const uploadsPartnerIdx = lowerSegments.findIndex(
    (segment, idx) => segment === "uploads" && lowerSegments[idx + 1] === "partner",
  );
  const isFirstPartyOrigin = isRelative || trustedOrigins.has(parsed.origin);
  const targetsUploadsNamespace =
    uploadsPartnerIdx !== -1 || (isFirstPartyOrigin && lowerSegments[0] === "uploads");

  if (!targetsUploadsNamespace) {
    return;
  }

  // Any reference to `/uploads/partner/...` targeting another organization is a tenant isolation violation,
  // even when obfuscated with double slashes, percent-encoding, casing, or prefix paths.
  if (uploadsPartnerIdx !== -1) {
    const orgSegment = normalizedSegments[uploadsPartnerIdx + 2];
    if (!orgSegment || orgSegment !== safeOrgDir) {
      throw new ApiError(
        403,
        "TENANT_ISOLATION_VIOLATION",
        "Geen toegang tot media van een andere partnerorganisatie.",
      );
    }
  }

  // Absolute `/uploads/...` references must match a trusted first-party origin exactly.
  if (!isRelative && !trustedOrigins.has(parsed.origin)) {
    throw new ApiError(
      403,
      "TENANT_ISOLATION_VIOLATION",
      "Geen toegang tot partnermedia op een onbekende origin.",
    );
  }

  // Enforce canonical `/uploads/partner/<safeOrgDir>/<fileName>` or
  // `/api/v1/uploads/partner/<safeOrgDir>/<fileName>` with exact path segments and no smuggling.
  const hasEmptyInnerSegment = rawSegments.some((segment) => segment.length === 0);
  const hasPercentEncoding = rawPathPortion.includes("%") || parsed.pathname.includes("%");
  const isLegacyUploadPath =
    uploadsPartnerIdx === 0 &&
    normalizedSegments.length === 4 &&
    normalizedSegments[0] === "uploads" &&
    normalizedSegments[1] === "partner";
  const isApiUploadPath =
    uploadsPartnerIdx === 2 &&
    normalizedSegments.length === 6 &&
    normalizedSegments[0] === "api" &&
    normalizedSegments[1] === "v1" &&
    normalizedSegments[2] === "uploads" &&
    normalizedSegments[3] === "partner";
  const orgSegment = isLegacyUploadPath
    ? normalizedSegments[2]
    : isApiUploadPath
      ? normalizedSegments[4]
      : undefined;
  const fileName = isLegacyUploadPath
    ? normalizedSegments[3]
    : isApiUploadPath
      ? normalizedSegments[5]
      : undefined;
  if (
    (!isLegacyUploadPath && !isApiUploadPath) ||
    orgSegment !== safeOrgDir ||
    !fileName ||
    !SAFE_UPLOAD_FILENAME_RE.test(fileName) ||
    hasEmptyInnerSegment ||
    hasPercentEncoding ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldig partner-mediapad.");
  }
}

export function slugifyDutch(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}
