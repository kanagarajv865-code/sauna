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
  const [email, setEmail] = React.useState("");
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState<"OWNER" | "MANAGER" | "STAFF">("STAFF");
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadStaff = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/partner/staff", { cache: "no-store" });
      const json = (await res.json()) as StaffPayload & { error?: { message?: string } };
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
  }

  async function handleRoleChange(memberId: string, nextRole: "OWNER" | "MANAGER" | "STAFF") {
    setError(null);
    setNotice(null);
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
    setNotice("Rol bijgewerkt.");
    await loadStaff();
  }

  async function handleRemove(memberId: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/v1/partner/staff?memberId=${encodeURIComponent(memberId)}`, {
      method: "DELETE",
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Verwijderen mislukt.");
      return;
    }
    setNotice("Teamlid verwijderd.");
    await loadStaff();
  }

  const canManage = data?.currentRole === "OWNER" || data?.currentRole === "MANAGER";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="font-serif text-3xl text-charcoal">Team &amp; Medewerkers</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Geef medewerkers veilig toegang met rolgebaseerde rechten (Eigenaar, Manager of Medewerker).
        </p>
      </div>

      {notice ? (
        <div className="rounded-lg border border-sage/40 bg-sage-soft px-4 py-3 text-sm text-sage">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
          {error}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Huidige teamleden ({data?.members.length ?? 0})</CardTitle>
          <CardDescription>
            OWNER: volledig beheer &amp; teamrollen · MANAGER: locaties, suites &amp; agenda · STAFF: boekingen &amp; blokkades.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-sm text-ink-muted">Teamleden laden...</p>
          ) : (
            data?.members.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-charcoal">{m.name}</p>
                  <p className="text-xs text-ink-muted">{m.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  {data.currentRole === "OWNER" ? (
                    <select
                      value={m.role}
                      onChange={(e) =>
                        handleRoleChange(m.id, e.target.value as "OWNER" | "MANAGER" | "STAFF")
                      }
                      className="h-8 rounded-md border border-border-strong bg-surface-elevated px-2.5 text-xs"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="MANAGER">MANAGER</option>
                      <option value="STAFF">STAFF</option>
                    </select>
                  ) : (
                    <Badge tone="bronze">{m.role}</Badge>
                  )}
                  {canManage ? (
                    <Button size="sm" variant="ghost" onClick={() => handleRemove(m.id)}>
                      Verwijder
                    </Button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Medewerker toevoegen</CardTitle>
            <CardDescription>
              Voeg een collega toe op e-mailadres. Bestaat er nog geen account, dan wordt een voorbereid medewerkerprofiel aangemaakt.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddMember} className="grid gap-3 sm:grid-cols-4 sm:items-end">
              <div className="space-y-1">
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
              <div className="space-y-1">
                <Label htmlFor="st-name">Naam</Label>
                <Input
                  id="st-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Voor- en achternaam"
                />
              </div>
              <div className="space-y-1">
                <Label>Rol</Label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as "OWNER" | "MANAGER" | "STAFF")}
                  className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-2.5 text-sm"
                >
                  <option value="STAFF">STAFF</option>
                  <option value="MANAGER">MANAGER</option>
                  {data?.currentRole === "OWNER" ? <option value="OWNER">OWNER</option> : null}
                </select>
              </div>
              <Button type="submit">Toevoegen</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
