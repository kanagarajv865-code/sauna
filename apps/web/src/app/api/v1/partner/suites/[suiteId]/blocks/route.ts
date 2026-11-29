import { z } from "zod";
import { createManualBlock, releaseManualBlock } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError, assertAnyPartnerAccess, assertPartnerOrgAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const createBlockSchema = z.object({
  startUtc: z.string().datetime({ offset: true }),
  endUtc: z.string().datetime({ offset: true }),
  reason: z.string().trim().min(2).max(255),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    const { suiteId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const suite = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    const membership = assertPartnerOrgAccess(
      principal,
      suite.location.partnerOrgId,
    );

    const body: unknown = await request.json().catch(() => null);
    const parsed = createBlockSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige blokkadegegevens.", {
        issues: parsed.error.issues,
      });
    }

    const block = await createManualBlock({
      suiteId,
      partnerOrgId: membership.partnerOrgId,
      actorUserId: principal!.userId,
      startUtc: new Date(parsed.data.startUtc),
      endUtc: new Date(parsed.data.endUtc),
      reason: parsed.data.reason,
    });

    return { block };
  }, 201);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    const { suiteId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const suite = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    const membership = assertPartnerOrgAccess(
      principal,
      suite.location.partnerOrgId,
    );

    const url = new URL(request.url);
    const allocationId = url.searchParams.get("allocationId")?.trim();
    if (!allocationId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Queryparameter allocationId is verplicht.",
      );
    }

    return releaseManualBlock({
      allocationId,
      partnerOrgId: membership.partnerOrgId,
      suiteId: suite.id,
    });
  });
}
