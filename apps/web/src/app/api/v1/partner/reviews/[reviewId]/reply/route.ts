import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAnyPartnerAccess, assertPartnerOrgAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const replySchema = z.object({
  reply: z.string().trim().min(5, "Schrijf minimaal 5 tekens.").max(1500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ reviewId: string }> },
) {
  return runApiHandler(async () => {
    const { reviewId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const review = await prisma.review.findUnique({
      where: { id: reviewId },
      include: { location: true },
    });
    if (!review) {
      throw new ApiError(404, "NOT_FOUND", "Beoordeling niet gevonden.");
    }

    assertPartnerOrgAccess(principal, review.location.partnerOrgId);

    await enforceRateLimits([
      {
        request,
        scope: "partner-review-reply-ip",
        limit: 20,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-review-reply-user",
        limit: 20,
        windowMs: 60_000,
        subjectKey: principal!.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = replySchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige reactie.", {
        issues: parsed.error.issues,
      });
    }

    const now = new Date();
    const updated = await prisma.review.update({
      where: { id: review.id },
      data: {
        partnerReply: parsed.data.reply,
        partnerRepliedAt: now,
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal!.userId,
        actorRole: principal!.platformRole,
        partnerOrgId: review.location.partnerOrgId,
        action: "PARTNER_REVIEW_REPLIED",
        targetType: "REVIEW",
        targetId: review.id,
      },
    });

    return {
      review: {
        id: updated.id,
        partnerReply: updated.partnerReply,
        partnerRepliedAt: updated.partnerRepliedAt?.toISOString() ?? null,
      },
    };
  });
}
