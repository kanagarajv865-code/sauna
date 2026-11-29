import crypto from "node:crypto";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { loadAuthPrincipalByUserId } from "@privesauna/db";
import { toErrorEnvelope, type AuthPrincipal } from "@privesauna/shared";
import { auth } from "./auth";

export async function getServerAuthPrincipal(
  requestHeaders?: Headers,
): Promise<AuthPrincipal | null> {
  const hdrs = requestHeaders ?? (await headers());
  const session = await auth.api.getSession({ headers: hdrs });
  if (!session?.user?.id) {
    return null;
  }
  return loadAuthPrincipalByUserId(session.user.id);
}

export async function runApiHandler<T>(
  handler: (context: { requestId: string }) => Promise<T>,
  status = 200,
): Promise<NextResponse> {
  const requestId = crypto.randomUUID();
  try {
    const data = await handler({ requestId });
    return NextResponse.json(data, {
      status,
      headers: { "x-request-id": requestId },
    });
  } catch (error) {
    const { statusCode, body } = toErrorEnvelope(error, requestId);
    return NextResponse.json(body, {
      status: statusCode,
      headers: { "x-request-id": requestId },
    });
  }
}
