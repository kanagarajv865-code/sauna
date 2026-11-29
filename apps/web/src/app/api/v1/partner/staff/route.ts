import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAnyPartnerAccess } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { resolvePartnerOrgAccess } from "@/lib/partner-context";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const addMemberSchema = z.object({
  orgId: z.string().optional(),
  email: z.string().trim().email("Voer een geldig e-mailadres in."),
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(["OWNER", "MANAGER", "STAFF"]).default("STAFF"),
});

const updateMemberSchema = z.object({
  orgId: z.string().optional(),
  memberId: z.string().min(1),
  role: z.enum(["OWNER", "MANAGER", "STAFF"]),
});

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const url = new URL(request.url);
    const membership = resolvePartnerOrgAccess(principal, url.searchParams.get("orgId"));

    const members = await prisma.partnerMember.findMany({
      where: { partnerOrgId: membership.partnerOrgId },
      include: {
        user: { select: { id: true, name: true, email: true, createdAt: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return {
      partnerOrgId: membership.partnerOrgId,
      currentRole: membership.role,
      members: members.map((m) => ({
        id: m.id,
        role: m.role,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  });
}

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);
    const body: unknown = await request.json().catch(() => null);
    const parsed = addMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige teamgegevens.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    const membership = resolvePartnerOrgAccess(principal, d.orgId, ["OWNER", "MANAGER"]);
    await enforceRateLimits([
      {
        request,
        scope: "partner-staff-write-ip",
        limit: 30,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-staff-write-org",
        limit: 20,
        windowMs: 60 * 60_000,
        subjectKey: membership.partnerOrgId,
      },
    ]);
    if (d.role === "OWNER" && membership.role !== "OWNER") {
      throw new ApiError(403, "FORBIDDEN", "Alleen een eigenaar kan een andere eigenaar toevoegen.");
    }

    const normalizedEmail = d.email.toLowerCase();
    const member = await prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({ where: { email: normalizedEmail } });
      if (user?.anonymizedAt) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Dit account is verwijderd en kan niet als teamlid worden toegevoegd.",
        );
      }
      if (!user) {
        user = await tx.user.create({
          data: {
            email: normalizedEmail,
            name: d.name ?? normalizedEmail.split("@")[0] ?? "Medewerker",
            platformRole: "CUSTOMER",
            emailVerified: false,
          },
        });
      }

      const existing = await tx.partnerMember.findUnique({
        where: {
          partnerOrgId_userId: { partnerOrgId: membership.partnerOrgId, userId: user.id },
        },
      });
      if (existing) {
        throw new ApiError(409, "CONFLICT", "Deze gebruiker is al lid van deze organisatie.");
      }

      const created = await tx.partnerMember.create({
        data: {
          partnerOrgId: membership.partnerOrgId,
          userId: user.id,
          role: d.role,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: principal!.userId,
          actorRole: principal!.platformRole,
          partnerOrgId: membership.partnerOrgId,
          action: "PARTNER_MEMBER_ADDED",
          targetType: "PARTNER_MEMBER",
          targetId: created.id,
          metadataJson: { email: normalizedEmail, role: d.role },
        },
      });

      return created;
    });

    return {
      member: {
        id: member.id,
        role: member.role,
        userId: member.user.id,
        name: member.user.name,
        email: member.user.email,
      },
    };
  }, 201);
}

export async function PATCH(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige rolwijziging.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    const membership = resolvePartnerOrgAccess(principal, d.orgId, ["OWNER"]);

    await enforceRateLimits([
      {
        request,
        scope: "partner-staff-write-ip",
        limit: 30,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-staff-write-org",
        limit: 20,
        windowMs: 60 * 60_000,
        subjectKey: membership.partnerOrgId,
      },
    ]);

    const target = await prisma.partnerMember.findUnique({ where: { id: d.memberId } });
    if (!target || target.partnerOrgId !== membership.partnerOrgId) {
      throw new ApiError(404, "NOT_FOUND", "Teamlid niet gevonden.");
    }

    if (target.role === "OWNER" && d.role !== "OWNER") {
      const ownerCount = await prisma.partnerMember.count({
        where: { partnerOrgId: membership.partnerOrgId, role: "OWNER" },
      });
      if (ownerCount <= 1) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Er moet minimaal één eigenaar binnen de organisatie blijven.",
        );
      }
    }

    const updated = await prisma.partnerMember.update({
      where: { id: target.id },
      data: { role: d.role },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal!.userId,
        actorRole: principal!.platformRole,
        partnerOrgId: membership.partnerOrgId,
        action: "PARTNER_MEMBER_ROLE_UPDATED",
        targetType: "PARTNER_MEMBER",
        targetId: updated.id,
        metadataJson: { fromRole: target.role, toRole: d.role },
      },
    });

    return { member: { id: updated.id, role: updated.role } };
  });
}

export async function DELETE(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);
    const url = new URL(request.url);
    const memberId = url.searchParams.get("memberId")?.trim();
    if (!memberId) {
      throw new ApiError(400, "VALIDATION_ERROR", "Queryparameter memberId is verplicht.");
    }
    const membership = resolvePartnerOrgAccess(principal, url.searchParams.get("orgId"), [
      "OWNER",
      "MANAGER",
    ]);

    await enforceRateLimits([
      {
        request,
        scope: "partner-staff-write-ip",
        limit: 30,
        windowMs: 60_000,
      },
      {
        request,
        scope: "partner-staff-write-org",
        limit: 20,
        windowMs: 60 * 60_000,
        subjectKey: membership.partnerOrgId,
      },
    ]);

    const target = await prisma.partnerMember.findUnique({ where: { id: memberId } });
    if (!target || target.partnerOrgId !== membership.partnerOrgId) {
      throw new ApiError(404, "NOT_FOUND", "Teamlid niet gevonden.");
    }
    if (target.role === "OWNER") {
      if (membership.role !== "OWNER") {
        throw new ApiError(403, "FORBIDDEN", "Alleen een eigenaar kan een eigenaar verwijderen.");
      }
      const ownerCount = await prisma.partnerMember.count({
        where: { partnerOrgId: membership.partnerOrgId, role: "OWNER" },
      });
      if (ownerCount <= 1) {
        throw new ApiError(
          409,
          "CONFLICT",
          "De laatste eigenaar kan niet worden verwijderd.",
        );
      }
    }

    await prisma.partnerMember.delete({ where: { id: target.id } });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal!.userId,
        actorRole: principal!.platformRole,
        partnerOrgId: membership.partnerOrgId,
        action: "PARTNER_MEMBER_REMOVED",
        targetType: "PARTNER_MEMBER",
        targetId: target.id,
      },
    });

    return { deleted: true, id: target.id };
  });
}
