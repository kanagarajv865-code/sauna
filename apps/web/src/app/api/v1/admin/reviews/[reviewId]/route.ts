import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAdminAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const moderateSchema = z.object({
  status: z.enum(["PUBLISHED", "HIDDEN", "PENDING"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ reviewId: string }> },
) {
  return runApiHandler(async () => {
    const principal = assertAdminAccess(await getServerAuthPrincipal(request.headers));
    const { reviewId } = await context.params;

    const body: unknown = await request.json().catch(() => null);
    const parsed = moderateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige reviewstatus.");
    }

    const review = await prisma.review.findUnique({
      where: { id: reviewId },
      include: { location: { select: { partnerOrgId: true } } },
    });
    if (!review) {
      throw new ApiError(404, "NOT_FOUND", "Review niet gevonden.");
    }

    const updated = await prisma.review.update({
      where: { id: reviewId },
      data: { status: parsed.data.status },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        partnerOrgId: review.location.partnerOrgId,
        action: "admin.review.moderate",
        targetType: "review",
        targetId: reviewId,
        metadataJson: { previousStatus: review.status, nextStatus: updated.status },
      },
    });

    return { review: updated };
  });
}
