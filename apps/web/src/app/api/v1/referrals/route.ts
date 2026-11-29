import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAuthenticated, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit, enforceRateLimits, hashRateLimitSubject } from "@/lib/rate-limit";
import { generateReferralCode } from "@/lib/seo";

export const dynamic = "force-dynamic";

const REFERRAL_AUTH_REQUIRED_MESSAGE =
  "Log in om een persoonlijke vriendencode aan te maken of te bekijken.";
const REFERRAL_STUB_ACCEPTED_MESSAGE =
  "Als dit e-mailadres in aanmerking komt, ontvang je je persoonlijke vriendencode per e-mail. Heb je al een account? Log in om je code direct te bekijken.";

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
    assertAuthenticated(principal);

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

    const body: unknown = await request.json().catch(() => null);
    const principal = await getServerAuthPrincipal(request.headers);

    // Branch 1: Claim / register a friend attribution against an existing referral code
    const claimParsed = claimReferralSchema.safeParse(body);
    if (claimParsed.success) {
      assertAuthenticated(principal);

      const normalizedCode = claimParsed.data.code.toUpperCase();
      const principalEmail = principal.email.toLowerCase();
      const requestedEmail = claimParsed.data.referredEmail?.toLowerCase();
      if (requestedEmail && requestedEmail !== principalEmail) {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Je kunt een vriendencode alleen koppelen aan je eigen e-mailadres.",
        );
      }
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
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Je kunt je eigen vriendencode niet voor jezelf gebruiken.",
        );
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

    // Branch 2: Issue or retrieve personal referral code.
    // In non-stub/live mode, require authentication up front to eliminate any
    // account or referral-code email enumeration oracle. In stub mode (used by the
    // public GiftVoucherClient storefront sandbox), only create a code for fresh
    // guest emails, and return an identical response for existing codes, existing
    // accounts, and fresh emails so existence is never leaked.
    const env = parseEnv();
    const isStubMode = env.PAYMENTS_PROVIDER === "stub";
    if (!principal && !isStubMode) {
      throw new ApiError(401, "UNAUTHORIZED", REFERRAL_AUTH_REQUIRED_MESSAGE);
    }

    const parsed = createReferralSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Vul een geldige naam en e-mailadres in.");
    }

    if (principal) {
      const ownerEmail = principal.email.toLowerCase();
      if (parsed.data.ownerEmail && parsed.data.ownerEmail.toLowerCase() !== ownerEmail) {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Je kunt alleen een vriendencode beheren voor je eigen account.",
        );
      }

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
    }

    const ownerEmail = parsed.data.ownerEmail?.toLowerCase();
    const ownerName = parsed.data.ownerName;
    if (!ownerEmail || !ownerName) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Naam en e-mailadres zijn verplicht om een vriendencode aan te maken.",
      );
    }

    await enforceRateLimit({
      request,
      scope: "referrals-issue-email",
      limit: 5,
      windowMs: 60 * 60_000,
      subjectKey: hashRateLimitSubject(ownerEmail),
    });

    const [existing, registeredOwner] = await Promise.all([
      prisma.referralCode.findFirst({
        where: { ownerEmail },
        select: { id: true },
      }),
      prisma.user.findUnique({
        where: { email: ownerEmail },
        select: { id: true },
      }),
    ]);

    if (!existing && !registeredOwner) {
      await prisma.referralCode.create({
        data: {
          code: generateReferralCode(ownerName),
          ownerUserId: null,
          ownerEmail,
          ownerName,
          rewardCents: 1500,
          friendRewardCents: 1500,
        },
      });
    }

    return {
      accepted: true,
      message: REFERRAL_STUB_ACCEPTED_MESSAGE,
    };
  });
}
