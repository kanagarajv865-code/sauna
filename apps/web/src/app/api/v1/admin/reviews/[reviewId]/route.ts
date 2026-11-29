import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ADMIN_MODERATION_ROLES, ApiError } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const moderateSchema = z.object({
  status: z.enum(["PUBLISHED", "HIDDEN", "PENDING"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ reviewId: string }> },
) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_MODERATION_ROLES,
    );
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

    const updated = await prisma.$transaction(async (tx) => {
      const updatedReview = await tx.review.update({
        where: { id: reviewId },
        data: { status: parsed.data.status },
      });

      const aggregate = await tx.review.aggregate({
        where: { locationId: review.locationId, status: "PUBLISHED" },
        _avg: { ratingOverall: true },
        _count: { id: true },
      });

      await tx.location.update({
        where: { id: review.locationId },
        data: {
          ratingAvg: Math.round((aggregate._avg.ratingOverall ?? 0) * 100) / 100,
          reviewCount: aggregate._count.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          partnerOrgId: review.location.partnerOrgId,
          action: "admin.review.moderate",
          targetType: "review",
          targetId: reviewId,
          metadataJson: {
            previousStatus: review.status,
            nextStatus: updatedReview.status,
            locationId: review.locationId,
          },
        },
      });

      return updatedReview;
    });

    return { review: updated };
  });
}
