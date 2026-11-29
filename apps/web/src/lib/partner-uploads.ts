import path from "node:path";
import { ApiError, parseEnv } from "@privesauna/shared";

const SAFE_ORG_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_FILE_NAME_REGEX = /^[0-9]{10,16}-[a-f0-9]{12,24}\.(jpg|png|webp)$/;

export function isValidPartnerUploadOrgId(orgId: string): boolean {
  return SAFE_ORG_ID_REGEX.test(orgId);
}

export function isValidPartnerUploadFileName(fileName: string): boolean {
  return SAFE_FILE_NAME_REGEX.test(fileName);
}

export function sanitizePartnerUploadOrgId(partnerOrgId: string): string {
  const safe = partnerOrgId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safe || !SAFE_ORG_ID_REGEX.test(safe)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige organisatie-identificatie voor upload.");
  }
  return safe;
}

export function resolvePartnerUploadsRoot(): string {
  const env = parseEnv();
  const baseDir = path.isAbsolute(env.LOCAL_STORAGE_DIR)
    ? env.LOCAL_STORAGE_DIR
    : path.resolve(process.cwd(), env.LOCAL_STORAGE_DIR);
  return path.join(baseDir, "partner-uploads");
}

/**
 * Resolves a validated absolute file path strictly contained inside `rootDir`.
 * Returns null if either segment fails strict validation or escapes `rootDir`.
 */
export function resolvePartnerUploadFilePath(
  rootDir: string,
  orgId: string,
  fileName: string,
): string | null {
  if (!isValidPartnerUploadOrgId(orgId) || !isValidPartnerUploadFileName(fileName)) {
    return null;
  }
  const normalizedRoot = path.resolve(rootDir);
  const candidate = path.resolve(normalizedRoot, orgId, fileName);
  if (!candidate.startsWith(`${normalizedRoot}${path.sep}`)) {
    return null;
  }
  return candidate;
}

export function resolveLegacyPublicUploadPath(orgId: string, fileName: string): string | null {
  const legacyRoot = path.resolve(process.cwd(), "public", "uploads", "partner");
  return resolvePartnerUploadFilePath(legacyRoot, orgId, fileName);
}
