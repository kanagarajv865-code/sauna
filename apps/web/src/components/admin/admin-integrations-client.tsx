"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";

interface MonitorData {
  metrics: {
    totalConnections: number;
    healthyConnections: number;
    staleConnections: number;
    disconnectedConnections: number;
    openConflicts: number;
    deadLetterOutboxJobs: number;
  };
  unhealthyConnections: Array<{
    id: string;
    provider: string;
    healthStatus: string;
    consecutiveFailures: number;
    lastSyncedAt: string | null;
    lastErrorMessage: string | null;
    partnerOrg: { tradeName: string };
    suite: { name: string; location: { name: string; city: string } };
  }>;
  openConflicts: Array<{
    id: string;
    conflictType: string;
    severity: string;
    summary: string;
    createdAt: string;
    suite: { name: string };
    booking: { bookingNumber: string } | null;
  }>;
  deadLetterJobs: Array<{
    id: string;
    operation: string;
    attempts: number;
    lastError: string | null;
    suite: { name: string };
    booking: { bookingNumber: string } | null;
  }>;
}

export function AdminIntegrationsClient() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/calendars/monitor", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Kon integratiemonitor niet laden.");
      setData(json as MonitorData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolveConflict(conflictId: string, resolution: "RESOLVED" | "DISMISSED") {
    setBusyId(conflictId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/conflicts/${conflictId}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: resolution,
          resolutionNotes: "Afgehandeld via Admin Integratiemonitor",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Conflict oplossen mislukt.");
      setMessage(`Conflict gemarkeerd als ${resolution}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusyId(null);
    }
  }

  async function replayDeadLetter(jobId: string) {
    setBusyId(jobId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/calendars/outbox/${jobId}/replay`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Replay mislukt.");
      setMessage("Dead-letter outbox job opnieuw ingepland.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !data) {
    return <p className="text-sm text-ink-muted">Integratiemonitor laden...</p>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Integraties & Conflictwachtrij</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Monitor Google, Microsoft en iCal koppelingen, los dubbele boekingsconflicten op en herstart vastgelopen outbox-jobs.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Vernieuwen
        </Button>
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

      {data && (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Card><CardHeader><CardDescription>Koppelingen</CardDescription><CardTitle className="text-2xl">{data.metrics.totalConnections}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Gezond</CardDescription><CardTitle className="text-2xl">{data.metrics.healthyConnections}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Verouderd</CardDescription><CardTitle className="text-2xl">{data.metrics.staleConnections}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Verbroken</CardDescription><CardTitle className="text-2xl">{data.metrics.disconnectedConnections}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Open conflicten</CardDescription><CardTitle className="text-2xl">{data.metrics.openConflicts}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Dead-letter</CardDescription><CardTitle className="text-2xl">{data.metrics.deadLetterOutboxJobs}</CardTitle></CardHeader></Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Openstaande kalenderconflicten ({data?.openConflicts.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data?.openConflicts.length === 0 ? (
            <p className="text-sm text-ink-muted">Geen openstaande conflicten.</p>
          ) : (
            data?.openConflicts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white/70 p-4 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone="terracotta">{c.severity}</Badge>
                    <span className="font-medium text-charcoal">{c.suite.name}</span>
                    {c.booking && <Badge tone="sand">{c.booking.bookingNumber}</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{c.summary}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={busyId === c.id} onClick={() => void resolveConflict(c.id, "RESOLVED")}>
                    Markeer opgelost
                  </Button>
                  <Button size="sm" variant="outline" disabled={busyId === c.id} onClick={() => void resolveConflict(c.id, "DISMISSED")}>
                    Negeer
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ongezonde agendakoppelingen ({data?.unhealthyConnections.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data?.unhealthyConnections.length === 0 ? (
            <p className="text-sm text-ink-muted">Alle agendakoppelingen zijn gezond.</p>
          ) : (
            data?.unhealthyConnections.map((conn) => (
              <div key={conn.id} className="rounded-xl border border-border bg-white/70 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="terracotta">{conn.healthStatus}</Badge>
                  <Badge tone="sand">{conn.provider}</Badge>
                  <span className="font-medium text-charcoal">
                    {conn.suite.location.name} — {conn.suite.name}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Partner: {conn.partnerOrg.tradeName} · Fouten op rij: {conn.consecutiveFailures} ·{" "}
                  {conn.lastErrorMessage ?? "Geen foutmelding"}
                </p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dead-letter outbound jobs ({data?.deadLetterJobs.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data?.deadLetterJobs.length === 0 ? (
            <p className="text-sm text-ink-muted">Geen vastgelopen outbound jobs.</p>
          ) : (
            data?.deadLetterJobs.map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white/70 p-4 text-sm">
                <div>
                  <span className="font-medium text-charcoal">
                    {job.operation} · {job.suite.name} ({job.booking?.bookingNumber ?? "-"})
                  </span>
                  <p className="text-xs text-ink-muted">
                    Pogingen: {job.attempts} · {job.lastError ?? "-"}
                  </p>
                </div>
                <Button size="sm" disabled={busyId === job.id} onClick={() => void replayDeadLetter(job.id)}>
                  Opnieuw uitvoeren
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
