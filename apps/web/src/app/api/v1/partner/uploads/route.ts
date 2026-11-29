import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ApiError, detectImageMagicMime, type SupportedImageMime } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { resolvePartnerOrgAccess } from "@/lib/partner-context";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_MIME_TO_EXT: Record<SupportedImageMime, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Local-filesystem photo upload for partner venues & suites (zero paid object storage).
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "partner-uploads",
      limit: 25,
      windowMs: 60_000,
    });

    const principal = await getServerAuthPrincipal(request.headers);
    const formData = await request.formData();
    const orgIdRaw = formData.get("orgId");
    const membership = resolvePartnerOrgAccess(
      principal,
      typeof orgIdRaw === "string" ? orgIdRaw : null,
      ["OWNER", "MANAGER"],
    );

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
    const detectedMime = detectImageMagicMime(bytes);
    if (!detectedMime || (file.type && file.type !== detectedMime)) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Alleen geldige JPG-, PNG- en WebP-afbeeldingen zijn toegestaan.",
      );
    }

    const ext = ALLOWED_MIME_TO_EXT[detectedMime];
    const safeOrgDir = membership.partnerOrgId.replace(/[^a-zA-Z0-9_-]/g, "");
    const fileName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`;
    const targetDir = path.join(process.cwd(), "public", "uploads", "partner", safeOrgDir);
    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(path.join(targetDir, fileName), bytes);

    return {
      url: `/uploads/partner/${safeOrgDir}/${fileName}`,
      mimeType: detectedMime,
      sizeBytes: bytes.length,
    };
  }, 201);
}
