"use client";

import { useCallback, useEffect, useState } from "react";
import { formatEuroCents } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";

interface AdminFinanceData {
  summary: {
    unsettledCount: number;
    unsettledGrossCents: number;
    unsettledCommissionCents: number;
    unsettledNetCents: number;
  };
  partners: Array<{ id: string; tradeName: string }>;
  commissionRules: Array<{
    id: string;
    scope: string;
    partnerName: string | null;
    commissionBps: number;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>;
  payouts: Array<{
    id: string;
    partnerName: string;
    periodStart: string;
    periodEnd: string;
    status: string;
    grossCents: number;
    commissionCents: number;
    refundCents: number;
    netCents: number;
    sepaReference: string | null;
    lineItemCount: number;
  }>;
  recentPaidBookings: Array<{
    id: string;
    bookingNumber: string;
    status: string;
    customerName: string;
    locationName: string;
    suiteName: string;
    grossPaidCents?: number;
    amountPaidCents: number;
    refundedCents: number;
    refundableRemainingCents: number;
  }>;
}

export function AdminFinanceClient() {
  const [data, setData] = useState<AdminFinanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [scope, setScope] = useState<"GLOBAL" | "PARTNER">("GLOBAL");
  const [partnerOrgId, setPartnerOrgId] = useState("");
  const [commissionPct, setCommissionPct] = useState("15");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/finance", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Kon financiën niet laden.");
      setData(json as AdminFinanceData);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const pct = Number(commissionPct);
      if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
        throw new Error("Commissie moet tussen 0% en 50% liggen.");
      }
      const bps = Math.round(pct * 100);
      const res = await fetch("/api/v1/admin/commission-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          partnerOrgId: scope === "PARTNER" ? partnerOrgId : null,
          locationId: null,
          commissionBps: bps,
          effectiveFrom: new Date().toISOString(),
          effectiveTo: null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Commissieregel opslaan mislukt.");
      setMessage("Nieuwe commissieregel aangemaakt.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  async function handleBuildPayoutBatch() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const now = new Date();
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60_000);
      const res = await fetch("/api/v1/admin/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodStart: start.toISOString(),
          periodEnd: now.toISOString(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Uitbetalingen genereren mislukt.");
      const createdPayouts = Array.isArray(json?.payouts) ? json.payouts : [];
      setMessage(`${createdPayouts.length} uitbetalingsbatch(es) aangemaakt.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdatePayout(payoutId: string, status: "APPROVED" | "PAID") {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/payouts/${payoutId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Status bijwerken mislukt.");
      setMessage(`Uitbetaling gemarkeerd als ${status}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  async function handleFullRefund(bookingId: string, amountCents: number) {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const idempotencyKey = `admin-refund-${bookingId}-${crypto.randomUUID()}`;
      const res = await fetch(`/api/v1/admin/bookings/${bookingId}/refunds`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          amountCents,
          reason: "Terugbetaling geïnitieerd door EigenSauna support",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Terugbetaling mislukt.");
      setMessage("Terugbetaling verwerkt en creditnota aangemaakt.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return <p className="text-sm text-ink-muted">Financieel overzicht laden...</p>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Financiën, Commissies & Uitbetalingen</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Beheer commissietarieven, genereer partner-uitbetalingen en voer beheerder-terugbetalingen uit.
          </p>
        </div>
        <Button disabled={busy} onClick={() => void handleBuildPayoutBatch()}>
          Genereer uitbetalingsbatch (30d)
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
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardDescription>Openstaande bruto boekingen ({data.summary.unsettledCount})</CardDescription>
              <CardTitle className="text-2xl">{formatEuroCents(data.summary.unsettledGrossCents)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Openstaande commissie</CardDescription>
              <CardTitle className="text-2xl">{formatEuroCents(data.summary.unsettledCommissionCents)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Netto uit te betalen aan partners</CardDescription>
              <CardTitle className="text-2xl">{formatEuroCents(data.summary.unsettledNetCents)}</CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Nieuwe commissieregel</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateRule} className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-muted">Scope</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as "GLOBAL" | "PARTNER")}
                className="mt-1 rounded-lg border border-border bg-white px-3 py-2 text-sm"
              >
                <option value="GLOBAL">Globaal (standaard)</option>
                <option value="PARTNER">Specifieke partner</option>
              </select>
            </div>
            {scope === "PARTNER" && (
              <div>
                <label className="block text-xs font-medium text-ink-muted">Partner</label>
                <select
                  value={partnerOrgId}
                  onChange={(e) => setPartnerOrgId(e.target.value)}
                  required
                  className="mt-1 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Kies partner...</option>
                  {data?.partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.tradeName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-ink-muted">Commissie (%)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="50"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="mt-1 w-28 rounded-lg border border-border bg-white px-3 py-2 text-sm"
              />
            </div>
            <Button type="submit" disabled={busy}>
              Opslaan
            </Button>
          </form>

          <div className="mt-4 divide-y divide-border text-sm">
            {data?.commissionRules.map((rule) => (
              <div key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <Badge tone="sand">{rule.scope}</Badge>
                  <span className="ml-2 font-medium text-charcoal">
                    {(rule.commissionBps / 100).toFixed(2)}%
                  </span>
                  {rule.partnerName && (
                    <span className="ml-2 text-xs text-ink-muted">{rule.partnerName}</span>
                  )}
                </div>
                <span className="text-xs text-ink-muted">
                  Vanaf {rule.effectiveFrom.slice(0, 10)}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Partner-uitbetalingen ({data?.payouts.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data?.payouts.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen uitbetalingsbatches aangemaakt.</p>
          ) : (
            data?.payouts.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white/70 p-4 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-charcoal">{p.partnerName}</span>
                    <Badge tone={p.status === "PAID" ? "sage" : p.status === "APPROVED" ? "bronze" : "sand"}>
                      {p.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {p.periodStart.slice(0, 10)} t/m {p.periodEnd.slice(0, 10)} · {p.lineItemCount} regels · Netto{" "}
                    <strong>{formatEuroCents(p.netCents)}</strong> (SEPA: {p.sepaReference ?? "-"})
                  </p>
                </div>
                <div className="flex gap-2">
                  {p.status === "DRAFT" && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleUpdatePayout(p.id, "APPROVED")}>
                      Keur goed
                    </Button>
                  )}
                  {p.status !== "PAID" && (
                    <Button size="sm" disabled={busy} onClick={() => void handleUpdatePayout(p.id, "PAID")}>
                      Markeer uitbetaald
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recente betaalde boekingen & terugbetalingen</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {data?.recentPaidBookings.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-white/70 p-3 text-sm">
              <div>
                <span className="font-medium text-charcoal">{b.bookingNumber}</span> · {b.locationName} ({b.suiteName}) ·{" "}
                {b.customerName}
                <p className="text-xs text-ink-muted">
                  Betaald: {formatEuroCents(b.grossPaidCents ?? b.amountPaidCents)} · Terugbetaald:{" "}
                  {formatEuroCents(b.refundedCents)}
                </p>
              </div>
              {b.refundableRemainingCents > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleFullRefund(b.id, b.refundableRemainingCents)}
                >
                  Terugbetalen ({formatEuroCents(b.refundableRemainingCents)})
                </Button>
              ) : (
                <Badge tone="sand">Volledig terugbetaald</Badge>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
