"use client";

import * as React from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@privesauna/ui";
import { formatDutchShortDate, getPartnerRoleLabel } from "@/lib/partner-format";
import {
  PartnerAccessCard,
  PartnerAlert,
  PartnerPageHeader,
  PartnerSkeletonGrid,
} from "./partner-ui";

interface StaffPayload {
  partnerOrgId: string;
  currentRole: "OWNER" | "MANAGER" | "STAFF";
  members: Array<{
    id: string;
    role: "OWNER" | "MANAGER" | "STAFF";
    userId: string;
    name: string;
    email: string;
    createdAt: string;
  }>;
}

export function PartnerTeamClient() {
  const [data, setData] = React.useState<StaffPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [accessDenied, setAccessDenied] = React.useState<string | null>(null);
  const [email, setEmail] = React.useState("");
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState<"OWNER" | "MANAGER" | "STAFF">("STAFF");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadStaff = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    setAccessDenied(null);
    try {
      const res = await fetch("/api/v1/partner/staff", { cache: "no-store" });
      const json = (await res.json()) as StaffPayload & { error?: { message?: string } };
      if (res.status === 401 || res.status === 403) {
        setAccessDenied(
          json.error?.message ?? "Log in met een partneraccount om het team te beheren.",
        );
        return;
      }
      if (!res.ok) throw new Error(json.error?.message ?? "Team laden mislukt.");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout bij laden.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyAction("add");
    try {
      const res = await fetch("/api/v1/partner/staff", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, name: name || undefined, role }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Teamlid toevoegen mislukt.");
        return;
      }
      setEmail("");
      setName("");
      setNotice("Medewerker toegevoegd aan partnerorganisatie.");
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Teamlid toevoegen mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRoleChange(memberId: string, nextRole: "OWNER" | "MANAGER" | "STAFF") {
    setError(null);
    setNotice(null);
    setBusyAction(`role-${memberId}`);
    try {
      const res = await fetch("/api/v1/partner/staff", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ memberId, role: nextRole }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Rol wijzigen mislukt.");
        return;
      }
      setNotice(`Rol bijgewerkt naar ${getPartnerRoleLabel(nextRole)}.`);
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rol wijzigen mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRemove(memberId: string) {
    setError(null);
    setNotice(null);
    setBusyAction(`remove-${memberId}`);
    try {
      const res = await fetch(`/api/v1/partner/staff?memberId=${encodeURIComponent(memberId)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Verwijderen mislukt.");
        return;
      }
      setConfirmRemoveId(null);
      setNotice("Teamlid verwijderd.");
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verwijderen mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  if (accessDenied) {
    return <PartnerAccessCard message={accessDenied} />;
  }

  const canManage = data?.currentRole === "OWNER" || data?.currentRole === "MANAGER";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PartnerPageHeader
        kicker="Organisatie & rechten"
        title="Team & Medewerkers"
        subtitle="Geef collega's veilig toegang met heldere rolgebaseerde rechten (Eigenaar, Manager of Medewerker)."
      />

      {notice ? (
        <PartnerAlert tone="sage" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? (
        <PartnerAlert tone="terracotta" message={error} onDismiss={() => setError(null)} />
      ) : null}

      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="text-xl">Huidige teamleden ({data?.members.length ?? 0})</CardTitle>
          <CardDescription>
            Eigenaar: volledig beheer &amp; teamrollen · Manager: locaties, suites &amp; agenda ·
            Medewerker: boekingen &amp; blokkades.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-5">
          {loading ? (
            <PartnerSkeletonGrid cards={2} />
          ) : (
            data?.members.map((m) => {
              const confirming = confirmRemoveId === m.id;
              return (
                <div
                  key={m.id}
                  className="space-y-2.5 rounded-xl border border-border bg-surface/45 px-4 py-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium text-charcoal">{m.name}</p>
                      <p className="text-xs text-ink-muted">
                        {m.email} · Lid sinds {formatDutchShortDate(m.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {data.currentRole === "OWNER" ? (
                        <select
                          aria-label={`Rol voor ${m.name}`}
                          disabled={busyAction === `role-${m.id}`}
                          value={m.role}
                          onChange={(e) =>
                            void handleRoleChange(
                              m.id,
                              e.target.value as "OWNER" | "MANAGER" | "STAFF",
                            )
                          }
                          className="h-8 rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-xs text-charcoal"
                        >
                          <option value="OWNER">Eigenaar</option>
                          <option value="MANAGER">Manager</option>
                          <option value="STAFF">Medewerker</option>
                        </select>
                      ) : (
                        <Badge tone="bronze">{getPartnerRoleLabel(m.role)}</Badge>
                      )}
                      {canManage && !confirming ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmRemoveId(m.id)}
                        >
                          Verwijder
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {confirming ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-terracotta/35 bg-terracotta-soft/70 px-3 py-2 text-xs">
                      <span className="font-medium text-terracotta">
                        Toegang van {m.name} intrekken?
                      </span>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Annuleren
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="charcoal"
                          disabled={busyAction === `remove-${m.id}`}
                          onClick={() => void handleRemove(m.id)}
                        >
                          {busyAction === `remove-${m.id}`
                            ? "Verwijderen..."
                            : "Bevestig verwijderen"}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-xl">Medewerker toevoegen</CardTitle>
            <CardDescription>
              Voeg een collega toe op e-mailadres. Bestaat er nog geen account, dan wordt een
              voorbereid medewerkerprofiel aangemaakt.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleAddMember} className="grid gap-3 sm:grid-cols-4 sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="st-email">E-mailadres *</Label>
                <Input
                  id="st-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="collega@locatie.nl"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-name">Naam</Label>
                <Input
                  id="st-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Voor- en achternaam"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-role">Rol</Label>
                <select
                  id="st-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "OWNER" | "MANAGER" | "STAFF")}
                  className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-sm text-charcoal"
                >
                  <option value="STAFF">Medewerker</option>
                  <option value="MANAGER">Manager</option>
                  {data?.currentRole === "OWNER" ? <option value="OWNER">Eigenaar</option> : null}
                </select>
              </div>
              <Button type="submit" disabled={busyAction === "add"}>
                {busyAction === "add" ? "Toevoegen..." : "Toevoegen"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
