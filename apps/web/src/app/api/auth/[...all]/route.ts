import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import {
  buildRateLimitNextResponse,
  checkRequestRateLimit,
  hashRateLimitSubject,
} from "@/lib/rate-limit";

const handlers = toNextJsHandler(auth);

export const dynamic = "force-dynamic";

const SENSITIVE_AUTH_PATH_PATTERN =
  /\/(sign-in|sign-up|forget-password|request-password-reset|reset-password|change-password|verify-email|send-verification-email)(\/|$)/i;

async function extractNormalizedEmail(request: Request): Promise<string | null> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return null;
  }
  const cloned = request.clone();
  const payload = (await cloned.json().catch(() => null)) as Record<string, unknown> | null;
  const email = payload?.email;
  if (typeof email !== "string") {
    return null;
  }
  const normalized = email.trim().toLowerCase();
  return normalized.length >= 3 && normalized.length <= 254 ? normalized : null;
}

export async function GET(request: Request) {
  const decision = await checkRequestRateLimit({
    request,
    scope: "auth-get",
    limit: 120,
    windowMs: 60_000,
  });

  if (!decision.allowed) {
    return buildRateLimitNextResponse(
      decision,
      "Te veel authenticatieverzoeken. Probeer het over een minuut opnieuw.",
    );
  }

  return handlers.GET(request);
}

export async function POST(request: Request) {
  const pathname = new URL(request.url).pathname;
  const isSensitive = SENSITIVE_AUTH_PATH_PATTERN.test(pathname);

  const ipDecision = await checkRequestRateLimit({
    request,
    scope: isSensitive ? "auth-credential-ip" : "auth-post",
    limit: isSensitive ? 10 : 30,
    windowMs: 60_000,
  });

  if (!ipDecision.allowed) {
    return buildRateLimitNextResponse(
      ipDecision,
      "Te veel inlog- of registratiepogingen. Probeer het over een minuut opnieuw.",
    );
  }

  if (isSensitive) {
    const email = await extractNormalizedEmail(request);
    if (email) {
      const accountDecision = await checkRequestRateLimit({
        request,
        scope: "auth-credential-account",
        limit: 10,
        windowMs: 15 * 60_000,
        subjectKey: hashRateLimitSubject(email),
      });
      if (!accountDecision.allowed) {
        return buildRateLimitNextResponse(
          accountDecision,
          "Te veel inlog- of wachtwoordpogingen voor dit e-mailadres. Probeer het later opnieuw.",
        );
      }
    }
  }

  return handlers.POST(request);
}
