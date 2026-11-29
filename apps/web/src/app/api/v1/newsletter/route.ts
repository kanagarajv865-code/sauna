import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const subscribeSchema = z.object({
  email: z.string().trim().email().max(180),
  locale: z.enum(["nl", "en", "de"]).default("nl"),
  source: z.string().trim().max(60).default("storefront"),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const body: unknown = await request.json().catch(() => null);
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Voer een geldig e-mailadres in.");
    }

    const email = parsed.data.email.toLowerCase();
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
