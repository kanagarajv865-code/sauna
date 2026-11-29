import { z } from "zod";
import { createCommissionRule } from "@privesauna/payments";
import { ApiError, assertAdminAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const commissionRuleSchema = z
  .object({
    scope: z.enum(["GLOBAL", "PARTNER", "LOCATION"]),
    partnerOrgId: z.string().min(1).nullable(),
    locationId: z.string().min(1).nullable(),
    commissionBps: z.number().int().min(0).max(10_000),
    effectiveFrom: z.string().datetime({ offset: true }),
    effectiveTo: z.string().datetime({ offset: true }).nullable(),
  })
  .superRefine((value, ctx) => {
    const expectsPartner = value.scope === "PARTNER";
    const expectsLocation = value.scope === "LOCATION";
    if (expectsPartner !== (value.partnerOrgId !== null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["partnerOrgId"], message: "Partner hoort alleen bij scope PARTNER." });
    }
    if (expectsLocation !== (value.locationId !== null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["locationId"], message: "Locatie hoort alleen bij scope LOCATION." });
    }
  });

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminAccess(await getServerAuthPrincipal(request.headers));

    const body: unknown = await request.json().catch(() => null);
    const parsed = commissionRuleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige commissieregel.", {
        issues: parsed.error.issues,
      });
    }

    const rule = await createCommissionRule({
      scope: parsed.data.scope,
      partnerOrgId: parsed.data.partnerOrgId,
      locationId: parsed.data.locationId,
      commissionBps: parsed.data.commissionBps,
      effectiveFrom: new Date(parsed.data.effectiveFrom),
      effectiveTo: parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null,
      createdByAdminId: principal.userId,
    });
    return { rule };
  }, 201);
}
