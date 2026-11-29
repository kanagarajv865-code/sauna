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
} from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import {
  computePayoutComposition,
  formatDutchDateRange,
  formatDutchShortDate,
  getInvoiceTypeLabel,
  getPayoutScheduleLabel,
  getPayoutStatusMeta,
} from "@/lib/partner-format";
import {
  PartnerAccessCard,
  PartnerAlert,
  PartnerMetricCard,
  PartnerPageHeader,
  PartnerSkeletonGrid,
} from "./partner-ui";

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
    unsettledRefundCents?: number;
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
  const [accessDenied, setAccessDenied] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [invoiceTypeFilter, setInvoiceTypeFilter] = React.useState<string>("ALL");
  const [invoiceQuery, setInvoiceQuery] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      setAccessDenied(null);
      try {
        const res = await fetch("/api/v1/partner/finance", { cache: "no-store" });
        const json = (await res.json()) as FinancePayload & { error?: { message?: string } };
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          setAccessDenied(
            json.error?.message ??
              "Log in met een partneraccount om uitbetalingen en facturen te bekijken.",
          );
          return;
        }
        if (!res.ok) {
          throw new Error(json.error?.message ?? "Financiën laden mislukt.");
        }
        setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Fout bij laden.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const invoiceTypes = React.useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const inv of data.invoices) set.add(inv.invoiceType);
    return Array.from(set);
  }, [data]);

  const filteredInvoices = React.useMemo(() => {
    if (!data) return [];
    const q = invoiceQuery.trim().toLowerCase();
    return data.invoices.filter((inv) => {
      if (invoiceTypeFilter !== "ALL" && inv.invoiceType !== invoiceTypeFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.bookingNumber?.toLowerCase().includes(q) ?? false) ||
        getInvoiceTypeLabel(inv.invoiceType).toLowerCase().includes(q)
      );
    });
  }, [data, invoiceTypeFilter, invoiceQuery]);

  if (accessDenied) {
    return <PartnerAccessCard message={accessDenied} />;
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="h-14 w-80 animate-pulse rounded-xl bg-surface" />
        <PartnerSkeletonGrid cards={4} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-4xl">
        <PartnerAlert tone="terracotta" message={error ?? "Geen financiële gegevens beschikbaar."} />
      </div>
    );
  }

  const commissionPctLabel = `${(data.organization.effectiveCommissionBps / 100)
    .toFixed(2)
    .replace(".", ",")}%`;
  const unsettledRefundCents = data.summary.unsettledRefundCents ?? 0;
  const composition = computePayoutComposition({
    grossCents: data.summary.unsettledGrossCents,
    commissionCents: data.summary.unsettledCommissionCents,
    refundCents: unsettledRefundCents,
    netCents: data.summary.unsettledNetCents,
  });

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PartnerPageHeader
        kicker="Uitbetalingen & administratie"
        title="Financiën, Uitbetalingen & Facturen"
        subtitle={`${data.organization.tradeName} · Schema: ${getPayoutScheduleLabel(
          data.organization.payoutSchedule,
        )} · Effectieve commissie: ${commissionPctLabel}`}
      />

      {!data.organization.hasIbanConfigured ? (
        <PartnerAlert
          tone="ochre"
          message="Er is nog geen uitbetalings-IBAN ingesteld voor deze organisatie. Uitbetalingen kunnen pas worden overgemaakt zodra een IBAN is geverifieerd."
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PartnerMetricCard
          label="Totale bruto omzet"
          value={formatEuroCents(data.summary.totalGrossCents)}
          hint={`${data.summary.totalBookingsCount} boekingen · ${formatEuroCents(
            data.summary.totalPaidCents,
          )} betaald`}
        />
        <PartnerMetricCard
          label="Klaar voor volgende uitbetaling"
          value={formatEuroCents(data.summary.unsettledNetCents)}
          hint={`${data.summary.unsettledItemsCount} openstaande boekingsregel(s)`}
          accent={data.summary.unsettledNetCents > 0 ? "sage" : "default"}
        />
        <PartnerMetricCard
          label="Openstaande commissie"
          value={formatEuroCents(data.summary.unsettledCommissionCents)}
          hint={`Effectief tarief ${commissionPctLabel}`}
          accent="bronze"
        />
        <PartnerMetricCard
          label="Uitbetalingsrekening"
          value={data.organization.hasIbanConfigured ? "IBAN actief" : "IBAN ontbreekt"}
          hint={data.organization.accountHolderName ?? "Rekeninghouder nog niet ingesteld"}
          accent={data.organization.hasIbanConfigured ? "sage" : "terracotta"}
        />
      </div>

      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <CardTitle className="text-xl">Opbouw openstaand saldo</CardTitle>
              <CardDescription>
                Transparante verdeling van nog uit te betalen boekingen voor de eerstvolgende{" "}
                {getPayoutScheduleLabel(data.organization.payoutSchedule).toLowerCase()} SEPA-batch.
              </CardDescription>
            </div>
            <span className="type-numeric text-sm font-medium text-charcoal">
              Bruto {formatEuroCents(data.summary.unsettledGrossCents)}
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          {data.summary.unsettledGrossCents <= 0 ? (
            <p className="text-sm text-ink-muted">
              Er staan momenteel geen openstaande boekingsregels klaar voor de volgende uitbetaling.
            </p>
          ) : (
            <>
              <div
                className="flex h-3 w-full overflow-hidden rounded-full bg-surface"
                aria-label="Verdeling openstaand saldo"
              >
                {composition.netPct > 0 ? (
                  <div
                    className="h-full bg-sage transition-all"
                    style={{ width: `${composition.netPct}%` }}
                  />
                ) : null}
                {composition.commissionPct > 0 ? (
                  <div
                    className="h-full bg-bronze transition-all"
                    style={{ width: `${composition.commissionPct}%` }}
                  />
                ) : null}
                {composition.refundPct > 0 ? (
                  <div
                    className="h-full bg-terracotta transition-all"
                    style={{ width: `${composition.refundPct}%` }}
                  />
                ) : null}
              </div>

              <div className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-surface/45 px-3.5 py-3">
                  <div className="flex items-center gap-2 text-ink-muted">
                    <span className="h-2.5 w-2.5 rounded-full bg-sage" />
                    <span>Netto voor jou ({composition.netPct}%)</span>
                  </div>
                  <p className="type-numeric mt-1 font-serif text-xl text-charcoal">
                    {formatEuroCents(data.summary.unsettledNetCents)}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-surface/45 px-3.5 py-3">
                  <div className="flex items-center gap-2 text-ink-muted">
                    <span className="h-2.5 w-2.5 rounded-full bg-bronze" />
                    <span>Platformcommissie ({composition.commissionPct}%)</span>
                  </div>
                  <p className="type-numeric mt-1 font-serif text-xl text-charcoal">
                    −{formatEuroCents(Math.abs(data.summary.unsettledCommissionCents))}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-surface/45 px-3.5 py-3">
                  <div className="flex items-center gap-2 text-ink-muted">
                    <span className="h-2.5 w-2.5 rounded-full bg-terracotta" />
                    <span>Restituties ({composition.refundPct}%)</span>
                  </div>
                  <p className="type-numeric mt-1 font-serif text-xl text-charcoal">
                    {unsettledRefundCents > 0
                      ? `−${formatEuroCents(unsettledRefundCents)}`
                      : formatEuroCents(0)}
                  </p>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="text-xl">Uitbetalingsbatches ({data.payouts.length})</CardTitle>
          <CardDescription>
            Periodieke SEPA-uitbetalingen na aftrek van commissie en eventuele restituties.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-5">
          {data.payouts.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen uitbetalingsbatches gegenereerd.</p>
          ) : (
            data.payouts.map((p) => {
              const statusMeta = getPayoutStatusMeta(p.status);
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface/45 px-4 py-3.5 text-sm sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-charcoal">
                        {formatDutchDateRange(p.periodStart, p.periodEnd)}
                      </p>
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                      {p.sepaReference ? (
                        <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                          {p.sepaReference}
                        </span>
                      ) : null}
                    </div>
                    <p className="type-numeric text-xs text-ink-muted">
                      {p.lineItemsCount} {p.lineItemsCount === 1 ? "regel" : "regels"} · Bruto{" "}
                      {formatEuroCents(p.grossCents)} · Commissie −
                      {formatEuroCents(Math.abs(p.commissionCents))} · Restituties{" "}
                      {p.refundCents > 0
                        ? `−${formatEuroCents(p.refundCents)}`
                        : formatEuroCents(0)}
                    </p>
                    {p.paidAt ? (
                      <p className="text-[11px] text-sage">
                        Overgemaakt op {formatDutchShortDate(p.paidAt)}
                      </p>
                    ) : null}
                  </div>
                  <div className="sm:text-right">
                    <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                      Netto uitbetaald
                    </p>
                    <p className="type-numeric font-serif text-xl text-charcoal">
                      {formatEuroCents(p.netCents)}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="space-y-4 border-b border-border/70 pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-xl">
                PDF-Facturen ({filteredInvoices.length})
              </CardTitle>
              <CardDescription>
                Doorlopend genummerde Nederlandse BTW-facturen, commissienota&apos;s en
                creditnota&apos;s voor je boekhouding.
              </CardDescription>
            </div>
            {data.invoices.length > 0 ? (
              <div className="w-full sm:w-64">
                <Input
                  aria-label="Zoek factuur"
                  value={invoiceQuery}
                  onChange={(e) => setInvoiceQuery(e.target.value)}
                  placeholder="Zoek op factuur- of boekingsnr..."
                />
              </div>
            ) : null}
          </div>

          {invoiceTypes.length > 1 ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setInvoiceTypeFilter("ALL")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  invoiceTypeFilter === "ALL"
                    ? "bg-charcoal text-canvas"
                    : "bg-surface text-charcoal-soft hover:bg-surface-muted"
                }`}
              >
                Alle facturen
              </button>
              {invoiceTypes.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setInvoiceTypeFilter(type)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    invoiceTypeFilter === type
                      ? "bg-charcoal text-canvas"
                      : "bg-surface text-charcoal-soft hover:bg-surface-muted"
                  }`}
                >
                  {getInvoiceTypeLabel(type)}
                </button>
              ))}
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-2.5 pt-5">
          {filteredInvoices.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {data.invoices.length === 0
                ? "Nog geen facturen uitgegeven."
                : "Geen facturen gevonden voor dit filter."}
            </p>
          ) : (
            filteredInvoices.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface/45 px-4 py-3 text-sm transition-colors hover:border-border-strong"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-charcoal">
                      {inv.invoiceNumber}
                    </span>
                    <Badge tone="sand">{getInvoiceTypeLabel(inv.invoiceType)}</Badge>
                  </div>
                  <p className="type-numeric mt-0.5 text-xs text-ink-muted">
                    {formatDutchShortDate(inv.issuedAt)}
                    {inv.bookingNumber ? ` · Boeking ${inv.bookingNumber}` : ""} · Subtotaal{" "}
                    {formatEuroCents(inv.subtotalCents)} · BTW {formatEuroCents(inv.vatCents)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="type-numeric font-serif text-lg text-charcoal">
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
