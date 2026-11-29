import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimits, hashRateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const subscribeSchema = z.object({
  email: z.string().trim().email().max(180),
  locale: z.enum(["nl", "en", "de"]).default("nl"),
  source: z.string().trim().max(60).default("storefront"),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "newsletter-subscribe-ip",
        limit: 10,
        windowMs: 60_000,
      },
      {
        request,
        scope: "newsletter-subscribe-hour",
        limit: 25,
        windowMs: 60 * 60_000,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Voer een geldig e-mailadres in.");
    }

    const email = parsed.data.email.toLowerCase();
    await enforceRateLimits([
      {
        request,
        scope: "newsletter-subscribe-email",
        limit: 3,
        windowMs: 15 * 60_000,
        subjectKey: hashRateLimitSubject(email),
      },
    ]);
    const subscriber = await prisma.newsletterSubscriber.upsert({
      where: { email },
      update: {
        locale: parsed.data.locale,
        unsubscribedAt: null,
      },
      create: {
        email,
        locale: parsed.data.locale,
        source: parsed.data.source,
      },
    });

    return {
      subscribed: true,
      email: subscriber.email,
      locale: subscriber.locale,
    };
  }, 201);
}
