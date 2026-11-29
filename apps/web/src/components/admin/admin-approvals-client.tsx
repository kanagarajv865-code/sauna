"use client";

import { useCallback, useEffect, useState } from "react";
import { ADMIN_OPERATIONS_ROLES, type PlatformRole } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";

interface ApprovalLocation {
  id: string;
  slug: string;
  name: string;
  city: string;
  province: string;
  status: string;
  suiteCount: number;
  bookingCount: number;
  partnerOrg: {
    id: string;
    tradeName: string;
    kvkNumber: string | null;
    vatNumber: string | null;
    status: string;
  };
}

interface ApprovalPartner {
  id: string;
  tradeName: string;
  legalName: string;
  kvkNumber: string | null;
  status: string;
  commissionOverrideBps: number | null;
  locationCount: number;
  bookingCount: number;
}

interface ModerationReview {
  id: string;
  status: string;
  ratingOverall: number;
  comment: string;
  bookingNumber: string;
  locationName: string;
  suiteName: string;
  customerName: string;
  createdAt: string;
}

interface ApprovalsData {
  locations: ApprovalLocation[];
  partners: ApprovalPartner[];
  reviews: ModerationReview[];
}

export function AdminApprovalsClient({
  platformRole,
}: {
  platformRole: PlatformRole;
}) {
  const canManageOperations = ADMIN_OPERATIONS_ROLES.includes(platformRole);
  const [data, setData] = useState<ApprovalsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/approvals", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Kon goedkeuringen niet laden.");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function updateLocation(locationId: string, payload: Record<string, unknown>, label: string) {
    setBusyId(locationId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/locations/${locationId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Bijwerken mislukt.");
      setMessage(label);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusyId(null);
    }
  }

  async function updatePartner(orgId: string, status: "ACTIVE" | "SUSPENDED" | "ONBOARDING") {
    setBusyId(orgId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/partners/${orgId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Bijwerken mislukt.");
      setMessage(`Partnerstatus bijgewerkt naar ${status}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusyId(null);
    }
  }

  async function moderateReview(reviewId: string, status: "PUBLISHED" | "HIDDEN") {
    setBusyId(reviewId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/reviews/${reviewId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Moderatie mislukt.");
      setMessage(`Reviewstatus bijgewerkt naar ${status}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !data) {
    return <p className="text-sm text-ink-muted">Goedkeuringswachtrij laden...</p>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="font-serif text-3xl text-charcoal">Goedkeuringen, Partners & Reviews</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Beoordeel nieuwe privé sauna locaties, beheer partnerstatussen en modereer geverifieerde reviews.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-lg border border-sage/40 bg-sage/10 px-4 py-3 text-sm text-charcoal">
          {message}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Locaties ({data?.locations.length ?? 0})</CardTitle>
          <CardDescription>
            Goedkeuring activeert de locatie (en een eventueel wachtende partnerorganisatie) en verstuurt een e-mailmelding.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {data?.locations.map((loc) => (
            <div
              key={loc.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-white/70 p-4 md:flex-row md:items-center md:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-charcoal">{loc.name}</span>
                  <Badge
                    tone={
                      loc.status === "ACTIVE"
                        ? "sage"
                        : loc.status === "PENDING_APPROVAL"
                          ? "ochre"
                          : loc.status === "REJECTED"
                            ? "terracotta"
                            : "sand"
                    }
                  >
                    {loc.status}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  {loc.city} ({loc.province}) · Partner: {loc.partnerOrg.tradeName} · KvK:{" "}
                  {loc.partnerOrg.kvkNumber ?? "-"} · {loc.suiteCount} suites · {loc.bookingCount} boekingen
                </p>
                {canManageOperations && loc.status === "PENDING_APPROVAL" && (
                  <input
                    type="text"
                    placeholder="Optionele reden bij afwijzing..."
                    value={rejectReasons[loc.id] ?? ""}
                    onChange={(e) =>
                      setRejectReasons((prev) => ({ ...prev, [loc.id]: e.target.value }))
                    }
                    className="mt-1 w-full max-w-md rounded-lg border border-border bg-white px-3 py-1.5 text-xs"
                  />
                )}
              </div>

              {canManageOperations && (
                <div className="flex flex-wrap items-center gap-2">
                  {loc.status !== "ACTIVE" && (
                    <Button
                      size="sm"
                      disabled={busyId === loc.id}
                      onClick={() =>
                        void updateLocation(
                          loc.id,
                          { status: "ACTIVE" },
                          `${loc.name} is goedgekeurd en staat nu live.`,
                        )
                      }
                    >
                      Goedkeuren
                    </Button>
                  )}
                  {loc.status !== "REJECTED" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === loc.id}
                      onClick={() =>
                        void updateLocation(
                          loc.id,
                          { status: "REJECTED", reason: rejectReasons[loc.id] || undefined },
                          `${loc.name} is afgewezen.`,
                        )
                      }
                    >
                      Afwijzen
                    </Button>
                  )}
                  {loc.status !== "PAUSED" && loc.status === "ACTIVE" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === loc.id}
                      onClick={() =>
                        void updateLocation(
                          loc.id,
                          { status: "PAUSED" },
                          `${loc.name} is gepauzeerd.`,
                        )
                      }
                    >
                      Pauzeren
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Partnerorganisaties ({data?.partners.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data?.partners.map((org) => (
            <div
              key={org.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white/70 p-4 text-sm"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-charcoal">{org.tradeName}</span>
                  <Badge tone={org.status === "ACTIVE" ? "sage" : org.status === "SUSPENDED" ? "terracotta" : "ochre"}>
                    {org.status}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  {org.legalName} · KvK {org.kvkNumber ?? "-"} · {org.locationCount} locaties ·{" "}
                  {org.bookingCount} boekingen
                </p>
              </div>
              {canManageOperations && (
                <div className="flex gap-2">
                  {org.status !== "ACTIVE" && (
                    <Button size="sm" disabled={busyId === org.id} onClick={() => void updatePartner(org.id, "ACTIVE")}>
                      Activeer
                    </Button>
                  )}
                  {org.status !== "SUSPENDED" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === org.id}
                      onClick={() => void updatePartner(org.id, "SUSPENDED")}
                    >
                      Pauzeer
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Reviewmoderatie ({data?.reviews.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data?.reviews.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen reviews om te modereren.</p>
          ) : (
            data?.reviews.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-white/70 p-4 text-sm md:flex-row md:items-start md:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-charcoal">
                      {r.locationName} — {r.suiteName}
                    </span>
                    <Badge tone={r.status === "PUBLISHED" ? "sage" : "terracotta"}>{r.status}</Badge>
                    <Badge tone="sand">{r.ratingOverall}/5</Badge>
                  </div>
                  <p className="text-charcoal">{r.comment}</p>
                  <p className="text-xs text-ink-muted">
                    {r.customerName} · Boeking {r.bookingNumber}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {r.status !== "PUBLISHED" && (
                    <Button size="sm" disabled={busyId === r.id} onClick={() => void moderateReview(r.id, "PUBLISHED")}>
                      Publiceren
                    </Button>
                  )}
                  {r.status !== "HIDDEN" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === r.id}
                      onClick={() => void moderateReview(r.id, "HIDDEN")}
                    >
                      Verbergen
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
