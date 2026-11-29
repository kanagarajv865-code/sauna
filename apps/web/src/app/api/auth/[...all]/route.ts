import { NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { buildRateLimitHeaders } from "@privesauna/shared";
import { auth } from "@/lib/auth";
import { checkRequestRateLimit } from "@/lib/rate-limit";

const handlers = toNextJsHandler(auth);

export const GET = handlers.GET;

export async function POST(request: Request) {
  const decision = await checkRequestRateLimit({
    request,
    scope: "auth-post",
    limit: 30,
    windowMs: 60_000,
  });

  if (!decision.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Te veel inlog- of registratiepogingen. Probeer het over een minuut opnieuw.",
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
