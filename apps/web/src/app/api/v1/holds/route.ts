import crypto from "node:crypto";
import { z } from "zod";
import { createBookingHold, resolveBookingPolicy } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError, extractClientIp, parseEnv } from "@privesauna/shared";
import {
  assertSessionOrAuth,
  extractSessionToken,
  getServerAuthPrincipal,
  runApiHandler,
} from "@/lib/rbac";
import { enforceRateLimits, hashRateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MAX_ACTIVE_HOLDS_PER_ACTOR = 3;

const createHoldSchema = z.object({
  suiteId: z.string().min(1),
  guestStartUtc: z.string().datetime({ offset: true }),
  guestEndUtc: z.string().datetime({ offset: true }),
  guestCount: z.number().int().min(1).max(24),
  addonIds: z.array(z.string().min(1)).max(20).optional(),
  sessionToken: z.string().min(8).max(128).optional(),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const clientIp = extractClientIp(request.headers);
    await enforceRateLimits([
      {
        request,
        scope: "holds-create-ip",
        limit: 15,
        windowMs: 60_000,
        subjectKey: clientIp,
      },
    ]);

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Header Idempotency-Key is verplicht voor het reserveren van een tijdslot.",
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = createHoldSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige reserveringsaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const principal = await getServerAuthPrincipal(request.headers);
    const sessionToken = extractSessionToken(request, { bodyToken: parsed.data.sessionToken });
    assertSessionOrAuth(
      principal,
      sessionToken,
      "Authenticatie of een geldige gast-sessietoken is verplicht om een tijdslot vast te houden.",
    );

    const actorKey = principal
      ? `user:${principal.userId}`
      : `session:${hashRateLimitSubject(sessionToken!)}`;

    await enforceRateLimits([
      {
        request,
        scope: "holds-create-actor",
        limit: 10,
        windowMs: 60_000,
        subjectKey: actorKey,
      },
      {
        request,
        scope: "holds-create-suite",
        limit: 6,
        windowMs: 60_000,
        subjectKey: `${clientIp}:${parsed.data.suiteId}`,
      },
    ]);

    const existingReplay = await prisma.bookingHold.findUnique({
      where: { idempotencyKey },
      select: { id: true },
    });

    if (!existingReplay) {
      const now = new Date();
      const sessionTokenHash =
        !principal && sessionToken
          ? crypto.createHash("sha256").update(sessionToken).digest("hex")
          : null;
      const activeHoldCount = await prisma.bookingHold.count({
        where: {
          status: "ACTIVE",
          expiresAtUtc: { gt: now },
          ...(principal
            ? { userId: principal.userId }
            : { sessionTokenHash }),
        },
      });
      if (activeHoldCount >= MAX_ACTIVE_HOLDS_PER_ACTOR) {
        throw new ApiError(
          429,
          "RATE_LIMITED",
          "Je hebt al het maximale aantal actieve tijdslot-reserveringen. Rond een lopende boeking af of annuleer een eerdere selectie.",
          { maxActiveHolds: MAX_ACTIVE_HOLDS_PER_ACTOR },
        );
      }
    }
    const env = parseEnv();

    let extrasCents = 0;
    const uniqueAddonIds = [...new Set(parsed.data.addonIds ?? [])];
    if (uniqueAddonIds.length > 0) {
      const suite = await prisma.suite.findUnique({
        where: { id: parsed.data.suiteId },
        select: { id: true, locationId: true },
      });
      if (!suite) {
        throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
      }
      const addons = await prisma.addonExtra.findMany({
        where: {
          id: { in: uniqueAddonIds },
          locationId: suite.locationId,
          isActive: true,
          OR: [{ suiteId: null }, { suiteId: suite.id }],
        },
      });
      if (addons.length !== uniqueAddonIds.length) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Een of meer gekozen extra's zijn niet beschikbaar voor deze suite.",
        );
      }
      for (const addon of addons) {
        extrasCents +=
          addon.pricingUnit === "PER_GUEST"
            ? addon.priceCents * parsed.data.guestCount
            : addon.priceCents;
      }
    }

    const hold = await createBookingHold({
      suiteId: parsed.data.suiteId,
      guestStartUtc: new Date(parsed.data.guestStartUtc),
      guestEndUtc: new Date(parsed.data.guestEndUtc),
      guestCount: parsed.data.guestCount,
      extrasCents,
      idempotencyKey,
      userId: principal?.userId ?? null,
      sessionToken: principal ? null : sessionToken,
      policy: resolveBookingPolicy(env),
      redisUrl: env.REDIS_URL,
    });

    return { hold };
  }, 201);
}
