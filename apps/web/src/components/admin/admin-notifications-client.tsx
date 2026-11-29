"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";

interface NotificationsData {
  metrics: {
    total: number;
    sent: number;
    suppressed: number;
    pending: number;
    failed: number;
  };
  logs: Array<{
    id: string;
    templateKey: string;
    locale: string;
    recipientEmail: string;
    subject: string;
    provider: string;
    status: string;
    attempts: number;
    lastError: string | null;
    sentAt: string | null;
    createdAt: string;
  }>;
}

export function AdminNotificationsClient() {
  const [data, setData] = useState<NotificationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (preserveError = false) => {
    setLoading(true);
    if (!preserveError) {
      setError(null);
    }
    try {
      const res = await fetch("/api/v1/admin/notifications", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Kon notificaties niet laden.");
      setData(json as NotificationsData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function triggerSweep() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SWEEP" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Sweep mislukt.");
      const r = json.result as {
        reminders24hSent: number;
        reminders2hSent: number;
        reviewInvitesSent: number;
        conflictAlertsSent?: number;
        pendingDelivered: number;
      };
      setMessage(
        `Sweep voltooid: ${r.reminders24hSent}x 24u-herinnering, ${r.reminders2hSent}x 2u-herinnering, ${r.reviewInvitesSent}x review-uitnodiging, ${r.conflictAlertsSent ?? 0}x conflictmelding, ${r.pendingDelivered} wachtend verwerkt.`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  async function resend(notificationId: string) {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "RESEND", notificationId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Opnieuw verzenden mislukt.");
      const updated = json.notification as
        | { status?: string; lastError?: string | null }
        | undefined;
      if (updated?.status === "FAILED") {
        setError(
          `Opnieuw verzenden mislukt${updated.lastError ? `: ${updated.lastError}` : "."}`,
        );
        await load(true);
      } else {
        setMessage(
          updated?.status === "SUPPRESSED"
            ? "Notificatie opnieuw verwerkt (lokaal onderdrukt via console-adapter)."
            : "Notificatie opnieuw verzonden.",
        );
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return <p className="text-sm text-ink-muted">Notificatielogboek laden...</p>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Notificaties & E-mailautomatisering</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Overzicht van alle transactionele e-mails (bevestigingen, herinneringen, review-uitnodigingen en partnermeldingen). Lokaal onderdrukt via console-adapter.
          </p>
        </div>
        <Button disabled={busy} onClick={() => void triggerSweep()}>
          Voer herinnering-sweep uit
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
        <div className="grid gap-4 sm:grid-cols-5">
          <Card><CardHeader><CardDescription>Totaal</CardDescription><CardTitle className="text-2xl">{data.metrics.total}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Verzonden</CardDescription><CardTitle className="text-2xl">{data.metrics.sent}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Lokaal onderdrukt</CardDescription><CardTitle className="text-2xl">{data.metrics.suppressed}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Wachtend</CardDescription><CardTitle className="text-2xl">{data.metrics.pending}</CardTitle></CardHeader></Card>
          <Card><CardHeader><CardDescription>Mislukt</CardDescription><CardTitle className="text-2xl">{data.metrics.failed}</CardTitle></CardHeader></Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recente e-mailmeldingen</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {data?.logs.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen notificaties verzonden of geregistreerd.</p>
          ) : (
            data?.logs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white/70 p-3.5 text-sm">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        log.status === "SENT"
                          ? "sage"
                          : log.status === "SUPPRESSED"
                            ? "sand"
                            : log.status === "FAILED"
                              ? "terracotta"
                              : "ochre"
                      }
                    >
                      {log.status}
                    </Badge>
                    <Badge tone="charcoal">{log.templateKey}</Badge>
                    <span className="font-medium text-charcoal">{log.subject}</span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    Aan: {log.recipientEmail} ({log.locale}) · Provider: {log.provider} · Pogingen: {log.attempts}
                    {log.lastError ? ` · Fout: ${log.lastError}` : ""}
                  </p>
                </div>
                {log.status === "FAILED" && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void resend(log.id)}>
                    Opnieuw proberen
                  </Button>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
