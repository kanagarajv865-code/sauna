import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAuthenticated } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const createReviewSchema = z.object({
  bookingId: z.string().min(1),
  ratingOverall: z.number().int().min(1).max(5),
  ratingCleanliness: z.number().int().min(1).max(5),
  ratingPrivacy: z.number().int().min(1).max(5),
  ratingFacilities: z.number().int().min(1).max(5),
  ratingValue: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10, "Schrijf minimaal 10 tekens.").max(2000),
});

/**
 * Strictly verified reviews: only the customer who owns a COMPLETED booking can post
 * one review per booking. Location rating average & count are recalculated atomically.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    await enforceRateLimits([
      {
        request,
        scope: "reviews-create-ip",
        limit: 10,
        windowMs: 60_000,
      },
      {
        request,
        scope: "reviews-create-user",
        limit: 10,
        windowMs: 60 * 60_000,
        subjectKey: principal.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = createReviewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige beoordeling.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;

    const review = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: d.bookingId },
        include: { review: { select: { id: true } } },
      });
      if (!booking) {
        throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
      }
      if (booking.customerId !== principal.userId) {
        throw new ApiError(403, "FORBIDDEN", "Je kunt alleen je eigen boeking beoordelen.");
      }
      if (booking.status !== "COMPLETED") {
        throw new ApiError(
          409,
          "CONFLICT",
          "Alleen afgeronde boekingen kunnen worden beoordeeld.",
          { status: booking.status },
        );
      }
      if (booking.review) {
        throw new ApiError(409, "CONFLICT", "Deze boeking heeft al een beoordeling.");
      }

      const created = await tx.review.create({
        data: {
          bookingId: booking.id,
          locationId: booking.locationId,
          suiteId: booking.suiteId,
          customerId: principal.userId,
          ratingOverall: d.ratingOverall,
          ratingCleanliness: d.ratingCleanliness,
          ratingPrivacy: d.ratingPrivacy,
          ratingFacilities: d.ratingFacilities,
          ratingValue: d.ratingValue,
          comment: d.comment,
          status: "PUBLISHED",
        },
      });

      const aggregate = await tx.review.aggregate({
        where: { locationId: booking.locationId, status: "PUBLISHED" },
        _avg: { ratingOverall: true },
        _count: { id: true },
      });

      await tx.location.update({
        where: { id: booking.locationId },
        data: {
          ratingAvg: Math.round((aggregate._avg.ratingOverall ?? 0) * 100) / 100,
          reviewCount: aggregate._count.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          action: "REVIEW_CREATED",
          targetType: "REVIEW",
          targetId: created.id,
          metadataJson: { bookingId: booking.id, locationId: booking.locationId },
        },
      });

      return created;
    });

    return {
      review: {
        id: review.id,
        bookingId: review.bookingId,
        ratingOverall: review.ratingOverall,
        comment: review.comment,
        createdAt: review.createdAt.toISOString(),
      },
    };
  }, 201);
}
