import { z } from "zod";
import { validateDiscountCode } from "@privesauna/booking-engine";
import { ApiError } from "@privesauna/shared";
import { enforceRateLimits } from "@/lib/rate-limit";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const optionalEmailSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().email().max(254).optional(),
);

const validateSchema = z.object({
  code: z.string().trim().min(3).max(60),
  subtotalCents: z.number().int().min(100),
  partnerOrgId: z.string().trim().min(1).nullable().optional(),
  customerEmail: optionalEmailSchema,
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "promos-validate-min",
        limit: 15,
        windowMs: 60_000,
      },
      {
        request,
        scope: "promos-validate-hour",
        limit: 60,
        windowMs: 60 * 60_000,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = validateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Voer een geldige kortings-, cadeaubon- of vriendencode in.",
      );
    }

    const principal = await getServerAuthPrincipal(request.headers);

    const validated = await validateDiscountCode({
      code: parsed.data.code,
      subtotalCents: parsed.data.subtotalCents,
      partnerOrgId: parsed.data.partnerOrgId ?? null,
      customerEmail: parsed.data.customerEmail ?? principal?.email ?? null,
      customerUserId: principal?.userId ?? null,
    });

    return {
      kind: validated.kind,
      code: validated.code,
      description: validated.description,
      discountCents: validated.discountCents,
      finalCents: validated.finalCents,
      ...(validated.remainingAfterCents !== undefined
        ? { remainingAfterCents: validated.remainingAfterCents }
        : {}),
    };
  });
}
