import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  ApiError,
  assertAnyPartnerAccess,
  DEFAULT_IMAGE_MAX_BYTES,
  validateUploadedImageBytes,
  type SupportedImageMime,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { resolvePartnerOrgAccess } from "@/lib/partner-context";
import { enforceRateLimits } from "@/lib/rate-limit";
import {
  resolvePartnerUploadFilePath,
  resolvePartnerUploadsRoot,
  sanitizePartnerUploadOrgId,
} from "@/lib/partner-uploads";

export const dynamic = "force-dynamic";

const ALLOWED_MIME_TO_EXT: Record<SupportedImageMime, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BYTES = DEFAULT_IMAGE_MAX_BYTES; // 5 MB
const MAX_MULTIPART_CONTENT_LENGTH = MAX_BYTES + 256 * 1024; // 5 MB + multipart boundary overhead

/**
 * Local-filesystem photo upload for partner venues & suites (zero paid object storage).
 * Files are persisted under LOCAL_STORAGE_DIR/partner-uploads and served dynamically
 * via GET /api/v1/uploads/partner/[orgId]/[fileName] so they work identically in
 * `next dev` and `next start` production builds.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "partner-uploads-ip",
        limit: 25,
        windowMs: 60_000,
      },
    ]);

    // Authenticate and verify partner access BEFORE parsing multipart body into memory
    const principal = await getServerAuthPrincipal(request.headers);
    const activeMemberships = assertAnyPartnerAccess(principal);
    if (!activeMemberships.some((m) => m.role === "OWNER" || m.role === "MANAGER")) {
      throw new ApiError(403, "FORBIDDEN", "Onvoldoende partnerrechten voor deze actie.");
    }

    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("multipart/form-data")) {
      throw new ApiError(400, "VALIDATION_ERROR", "Upload moet als multipart/form-data worden verzonden.");
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredContentLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredContentLength) && declaredContentLength > MAX_MULTIPART_CONTENT_LENGTH) {
        throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Bestand mag maximaal 5 MB groot zijn.");
      }
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Ongeldig uploadverzoek. Verstuur een multipart/form-data formulier met een afbeelding.",
      );
    }

    const orgIdRaw = formData.get("orgId");
    const membership = resolvePartnerOrgAccess(
      principal,
      typeof orgIdRaw === "string" ? orgIdRaw : null,
      ["OWNER", "MANAGER"],
    );

    await enforceRateLimits([
      {
        request,
        scope: "partner-uploads-user",
        limit: 20,
        windowMs: 60_000,
        subjectKey: principal!.userId,
      },
      {
        request,
        scope: "partner-uploads-org",
        limit: 40,
        windowMs: 15 * 60_000,
        subjectKey: membership.partnerOrgId,
      },
    ]);

    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Kies een afbeeldingsbestand om te uploaden.");
    }

    if (file.size <= 0 || file.size > MAX_BYTES) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Bestand mag maximaal 5 MB groot zijn.",
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const validation = validateUploadedImageBytes(bytes, {
      declaredMime: file.type,
      maxBytes: MAX_BYTES,
    });
    if (!validation.ok) {
      if (validation.reason === "EMPTY_OR_TOO_LARGE") {
        throw new ApiError(400, "VALIDATION_ERROR", "Bestand mag maximaal 5 MB groot zijn.");
      }
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Alleen geldige JPG-, PNG- en WebP-afbeeldingen zijn toegestaan.",
      );
    }

    const ext = ALLOWED_MIME_TO_EXT[validation.mimeType];
    const safeOrgDir = sanitizePartnerUploadOrgId(membership.partnerOrgId);
    const fileName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
    const uploadsRoot = resolvePartnerUploadsRoot();
    const targetPath = resolvePartnerUploadFilePath(uploadsRoot, safeOrgDir, fileName);
    if (!targetPath) {
      throw new ApiError(500, "INTERNAL_ERROR", "Kon uploadpad niet veilig bepalen.");
    }

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, bytes, { flag: "wx", mode: 0o644 });

    return {
      url: `/api/v1/uploads/partner/${safeOrgDir}/${fileName}`,
      mimeType: validation.mimeType,
      sizeBytes: validation.sizeBytes,
      width: validation.width,
      height: validation.height,
    };
  }, 201);
}
