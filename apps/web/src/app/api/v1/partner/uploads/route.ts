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
    assertAnyPartnerAccess(principal);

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
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldig multipart-uploadverzoek.");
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
    const safeOrgDir = membership.partnerOrgId.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeOrgDir) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige organisatie-identificatie voor upload.");
    }

    const uploadsRoot = path.resolve(process.cwd(), "public", "uploads", "partner");
    const targetDir = path.resolve(uploadsRoot, safeOrgDir);
    const fileName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
    const targetPath = path.resolve(targetDir, fileName);

    if (
      !targetDir.startsWith(`${uploadsRoot}${path.sep}`) ||
      !targetPath.startsWith(`${targetDir}${path.sep}`)
    ) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldig uploadpad.");
    }

    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(targetPath, bytes, { flag: "wx", mode: 0o644 });

    return {
      url: `/uploads/partner/${safeOrgDir}/${fileName}`,
      mimeType: validation.mimeType,
      sizeBytes: validation.sizeBytes,
      width: validation.width,
      height: validation.height,
    };
  }, 201);
}
