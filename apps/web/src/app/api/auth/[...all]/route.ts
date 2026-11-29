import { NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { buildRateLimitHeaders } from "@privesauna/shared";
import { auth } from "@/lib/auth";
import { checkRequestRateLimit } from "@/lib/rate-limit";

const handlers = toNextJsHandler(auth);

export const dynamic = "force-dynamic";

export const GET = handlers.GET;

export async function POST(request: Request) {
  const decision = await checkRequestRateLimit({
    request,
    scope: "auth-post",
    limit: 30,
    windowMs: 60_000,
  });

  if (!decision.allowed) {
    const message =
      "Te veel inlog- of registratiepogingen. Probeer het over een minuut opnieuw.";
    return NextResponse.json(
      {
        code: "RATE_LIMITED",
        message,
        error: {
          code: "RATE_LIMITED",
          message,
        },
      },
      {
        status: 429,
        headers: buildRateLimitHeaders(decision),
      },
    );
  }

  return handlers.POST(request);
}
