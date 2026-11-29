import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { detectImageMagicMime } from "@privesauna/shared";
import {
  resolveLegacyPublicUploadPath,
  resolvePartnerUploadFilePath,
  resolvePartnerUploadsRoot,
} from "@/lib/partner-uploads";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ orgId: string; fileName: string }>;
}

/**
 * Dynamically serves uploaded partner venue & suite photos from local storage so
 * runtime-uploaded images work in both `next dev` and `next start` builds.
 */
export async function GET(_request: Request, context: RouteContext) {
  const { orgId, fileName } = await context.params;
  const primaryPath = resolvePartnerUploadFilePath(resolvePartnerUploadsRoot(), orgId, fileName);
  if (!primaryPath) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Afbeelding niet gevonden." } },
      { status: 404 },
    );
  }

  let bytes: Buffer | null = null;
  try {
    bytes = await fs.readFile(primaryPath);
  } catch {
    const legacyPath = resolveLegacyPublicUploadPath(orgId, fileName);
    if (legacyPath) {
      try {
        bytes = await fs.readFile(legacyPath);
      } catch {
        bytes = null;
      }
    }
  }

  if (!bytes) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Afbeelding niet gevonden." } },
      { status: 404 },
    );
  }

  const detectedMime = detectImageMagicMime(bytes);
  if (!detectedMime) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Afbeelding niet gevonden." } },
      { status: 404 },
    );
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": detectedMime,
      "Content-Length": String(bytes.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
