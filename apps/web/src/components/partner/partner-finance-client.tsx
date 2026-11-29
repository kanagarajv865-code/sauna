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
} from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";

interface FinancePayload {
  organization: {
    tradeName: string;
    payoutSchedule: string;
    accountHolderName: string | null;
    hasIbanConfigured: boolean;
    effectiveCommissionBps: number;
  };
  summary: {
    totalBookingsCount: number;
    totalGrossCents: number;
    totalPaidCents: number;
    unsettledItemsCount: number;
    unsettledGrossCents: number;
    unsettledCommissionCents: number;
    unsettledNetCents: number;
  };
  payouts: Array<{
    id: string;
    periodStart: string;
    periodEnd: string;
    status: string;
    grossCents: number;
    commissionCents: number;
    refundCents: number;
    netCents: number;
    sepaReference: string | null;
    lineItemsCount: number;
    paidAt: string | null;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    bookingNumber: string | null;
    subtotalCents: number;
    vatCents: number;
    totalCents: number;
    issuedAt: string;
  }>;
}

export function PartnerFinanceClient() {
  const [data, setData] = React.useState<FinancePayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetch("/api/v1/partner/finance", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json.error) throw new Error(json.error.message ?? "Financiën laden mislukt.");
        setData(json as FinancePayload);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Fout bij laden."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-sm text-ink-muted">Financieel overzicht laden...</p>;
  if (error || !data) {
    return (
      <div className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
        {error ?? "Geen financiële gegevens beschikbaar."}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="font-serif text-3xl text-charcoal">Financiën, Uitbetalingen &amp; Facturen</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {data.organization.tradeName} · Uitbetalingsschema: {data.organization.payoutSchedule} ·
          Effectieve commissie: {(data.organization.effectiveCommissionBps / 100).toFixed(2)}%
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Totale bruto omzet</CardDescription>
            <CardTitle className="type-price text-3xl font-normal">
              {formatEuroCents(data.summary.totalGrossCents)}
            </CardTitle>
          </CardHeader>
          <CardContent className="type-numeric text-xs text-ink-muted">
            {data.summary.totalBookingsCount} bevestigde/afgeronde boekingen
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Openstaand netto saldo</CardDescription>
            <CardTitle className="type-price text-3xl font-normal">
              {formatEuroCents(data.summary.unsettledNetCents)}
            </CardTitle>
          </CardHeader>
          <CardContent className="type-numeric text-xs text-ink-muted">
            {data.summary.unsettledItemsCount} nog uit te betalen boekingsregel(s)
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Commissie (openstaand)</CardDescription>
            <CardTitle className="type-price text-3xl font-normal">
              {formatEuroCents(data.summary.unsettledCommissionCents)}
            </CardTitle>
          </CardHeader>
          <CardContent className="type-numeric text-xs text-ink-muted">
            Tarief {(data.organization.effectiveCommissionBps / 100).toFixed(2)}%
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Uitbetalingsrekening</CardDescription>
            <CardTitle className="font-serif text-2xl">
              {data.organization.hasIbanConfigured ? "IBAN ingesteld" : "IBAN ontbreekt"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-ink-muted">
            {data.organization.accountHolderName ?? "Stel rekeninghouder in"}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Uitbetalingsbatches ({data.payouts.length})</CardTitle>
          <CardDescription>Periodieke SEPA-uitbetalingen na aftrek van commissie en restituties.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {data.payouts.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen uitbetalingsbatches gegenereerd.</p>
          ) : (
            data.payouts.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-charcoal">
                    Periode {p.periodStart.slice(0, 10)} t/m {p.periodEnd.slice(0, 10)}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {p.lineItemsCount} regels · Bruto {formatEuroCents(p.grossCents)} · Commissie -
                    {formatEuroCents(p.commissionCents)} · Restituties -
                    {formatEuroCents(p.refundCents)}
                  </p>
                </div>
                <div className="text-right">
                  <Badge tone={p.status === "PAID" ? "sage" : "bronze"}>{p.status}</Badge>
                  <p className="mt-1 font-serif text-lg text-charcoal">
                    Netto {formatEuroCents(p.netCents)}
                  </p>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">PDF-Facturen ({data.invoices.length})</CardTitle>
          <CardDescription>Doorlopend genummerde Nederlandse BTW-facturen en creditnota&apos;s.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {data.invoices.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen facturen uitgegeven.</p>
          ) : (
            data.invoices.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-mono text-xs font-semibold text-charcoal">
                    {inv.invoiceNumber} · {inv.invoiceType}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Datum {inv.issuedAt.slice(0, 10)}
                    {inv.bookingNumber ? ` · Boeking ${inv.bookingNumber}` : ""} · BTW{" "}
                    {formatEuroCents(inv.vatCents)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium text-charcoal">
                    {formatEuroCents(inv.totalCents)}
                  </span>
                  <Button asChild size="sm" variant="outline">
                    <a href={`/api/v1/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">
                      Download PDF
                    </a>
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
