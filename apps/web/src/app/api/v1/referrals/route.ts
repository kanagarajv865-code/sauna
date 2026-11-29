import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAuthenticated } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit, enforceRateLimits, hashRateLimitSubject } from "@/lib/rate-limit";
import { generateReferralCode } from "@/lib/seo";

export const dynamic = "force-dynamic";

const createReferralSchema = z.object({
  ownerName: z.string().trim().min(2).max(120).optional(),
  ownerEmail: z.string().trim().email().max(180).optional(),
});

const claimReferralSchema = z.object({
  action: z.literal("claim"),
  code: z.string().trim().min(4).max(60),
  referredEmail: z.string().trim().email().max(180).optional(),
  referredName: z.string().trim().min(2).max(120).optional(),
});

export async function GET(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "referrals-get",
      limit: 20,
      windowMs: 60_000,
    });

    const url = new URL(request.url);
    const codeParam = url.searchParams.get("code")?.trim().toUpperCase();

    if (codeParam) {
      const referral = await prisma.referralCode.findUnique({
        where: { code: codeParam },
        include: { _count: { select: { attributions: true } } },
      });
      if (!referral || !referral.isActive) {
        throw new ApiError(404, "NOT_FOUND", "Vriendencode niet gevonden of niet meer actief.");
      }
      return {
        code: referral.code,
        ownerName: referral.ownerName,
        rewardCents: referral.rewardCents,
        friendRewardCents: referral.friendRewardCents,
        referralCount: referral._count.attributions,
      };
    }

    const principal = await getServerAuthPrincipal(request.headers);
    if (!principal) {
      throw new ApiError(400, "VALIDATION_ERROR", "Geef een vriendencode op of log in om je eigen code te bekijken.");
    }

    const existing = await prisma.referralCode.findFirst({
      where: {
        OR: [{ ownerUserId: principal.userId }, { ownerEmail: principal.email.toLowerCase() }],
      },
      include: { _count: { select: { attributions: true } } },
    });

    if (!existing) {
      return { referral: null };
    }

    if (existing.ownerUserId !== null && existing.ownerUserId !== principal.userId) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze vriendencode.");
    }

    return {
      referral: {
        code: existing.code,
        ownerName: existing.ownerName,
        rewardCents: existing.rewardCents,
        friendRewardCents: existing.friendRewardCents,
        referralCount: existing._count.attributions,
      },
    };
  });
}

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimits([
      {
        request,
        scope: "referrals-post-min",
        limit: 10,
        windowMs: 60_000,
      },
      {
        request,
        scope: "referrals-post-hour",
        limit: 30,
        windowMs: 60 * 60_000,
      },
    ]);

    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    const principalEmail = principal.email.toLowerCase();
    const body: unknown = await request.json().catch(() => null);

    // Branch 1: Claim / register a friend attribution against an existing referral code
    const claimParsed = claimReferralSchema.safeParse(body);
    if (claimParsed.success) {
      if (
        claimParsed.data.referredEmail &&
        claimParsed.data.referredEmail.toLowerCase() !== principalEmail
      ) {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Je kunt een vriendencode alleen koppelen aan het e-mailadres van je eigen account.",
        );
      }

      const normalizedCode = claimParsed.data.code.toUpperCase();
      const referredEmail = principalEmail;

      await enforceRateLimits([
        {
          request,
          scope: "referrals-claim-email",
          limit: 5,
          windowMs: 15 * 60_000,
          subjectKey: hashRateLimitSubject(principal.userId),
        },
        {
          request,
          scope: "referrals-claim-code",
          limit: 15,
          windowMs: 15 * 60_000,
          subjectKey: hashRateLimitSubject(normalizedCode),
        },
      ]);

      const referral = await prisma.referralCode.findUnique({
        where: { code: normalizedCode },
      });
      if (!referral || !referral.isActive) {
        throw new ApiError(404, "NOT_FOUND", "Ongeldige vriendencode.");
      }
      if (
        referral.ownerUserId === principal.userId ||
        referral.ownerEmail.toLowerCase() === referredEmail
      ) {
        throw new ApiError(400, "VALIDATION_ERROR", "Je kunt je eigen vriendencode niet voor jezelf gebruiken.");
      }

      const attribution = await prisma.referralAttribution.upsert({
        where: {
          referralCodeId_referredEmail: {
            referralCodeId: referral.id,
            referredEmail,
          },
        },
        update: {
          referredName: claimParsed.data.referredName ?? principal.name,
        },
        create: {
          referralCodeId: referral.id,
          referredEmail,
          referredName: claimParsed.data.referredName ?? principal.name,
          rewardCents: referral.friendRewardCents,
        },
      });

      return {
        status: attribution.status,
        code: referral.code,
        friendRewardCents: referral.friendRewardCents,
        message: `Vriendenkorting van €${(referral.friendRewardCents / 100).toFixed(2)} gekoppeld aan ${referredEmail}.`,
      };
    }

    // Branch 2: Issue or retrieve personal referral code (authenticated owner only)
    const parsed = createReferralSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Vul een geldige naam en e-mailadres in.");
    }

    if (
      parsed.data.ownerEmail &&
      parsed.data.ownerEmail.toLowerCase() !== principalEmail
    ) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Je kunt alleen een vriendencode aanmaken of bekijken voor je eigen account.",
      );
    }

    const ownerEmail = principalEmail;
    const ownerName = parsed.data.ownerName ?? principal.name;
    if (!ownerName) {
      throw new ApiError(400, "VALIDATION_ERROR", "Naam is verplicht om een vriendencode aan te maken.");
    }

    await enforceRateLimit({
      request,
      scope: "referrals-issue-email",
      limit: 5,
      windowMs: 60 * 60_000,
      subjectKey: hashRateLimitSubject(principal.userId),
    });

    const existing = await prisma.referralCode.findFirst({
      where: {
        OR: [{ ownerUserId: principal.userId }, { ownerEmail }],
      },
      include: { _count: { select: { attributions: true } } },
    });

    if (existing) {
      if (existing.ownerUserId !== null && existing.ownerUserId !== principal.userId) {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Deze vriendencode behoort tot een ander account.",
        );
      }

      if (existing.ownerUserId === null) {
        await prisma.referralCode.update({
          where: { id: existing.id },
          data: { ownerUserId: principal.userId },
        });
      }

      return {
        created: false,
        code: existing.code,
        ownerName: existing.ownerName,
        rewardCents: existing.rewardCents,
        friendRewardCents: existing.friendRewardCents,
        referralCount: existing._count.attributions,
      };
    }

    const created = await prisma.referralCode.create({
      data: {
        code: generateReferralCode(ownerName),
        ownerUserId: principal.userId,
        ownerEmail,
        ownerName,
        rewardCents: 1500,
        friendRewardCents: 1500,
      },
    });

    return {
      created: true,
      code: created.code,
      ownerName: created.ownerName,
      rewardCents: created.rewardCents,
      friendRewardCents: created.friendRewardCents,
      referralCount: 0,
    };
  });
}
