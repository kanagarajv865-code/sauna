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
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";
import {
  formatDutchDuration,
  formatDutchShortDate,
  getBookingStatusMeta,
  getInvoiceTypeLabel,
} from "@/lib/partner-format";
import {
  PartnerAccessCard,
  PartnerAlert,
  PartnerMetricCard,
  PartnerPageHeader,
  PartnerSkeletonGrid,
  StarRating,
} from "./partner-ui";

interface PartnerBookingsPayload {
  bookings: Array<{
    id: string;
    bookingNumber: string;
    status: string;
    locationName: string;
    locationCity?: string;
    suiteName: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string | null;
    guestStartUtc: string;
    guestEndUtc?: string;
    durationMins: number;
    guestCount: number;
    totalCents: number;
    amountPaidCents: number;
    notes: string | null;
    invoices?: Array<{
      id: string;
      invoiceNumber: string;
      invoiceType: string;
    }>;
  }>;
  reviews: Array<{
    id: string;
    bookingNumber: string;
    locationName: string;
    suiteName: string;
    customerFirstName: string;
    ratingOverall: number;
    comment: string;
    partnerReply: string | null;
    partnerRepliedAt: string | null;
    createdAt: string;
  }>;
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "ALL", label: "Alle statussen" },
  { value: "CONFIRMED", label: "Bevestigd" },
  { value: "PENDING_PAYMENT", label: "Wacht op betaling" },
  { value: "COMPLETED", label: "Afgerond" },
  { value: "CANCELLED_BY_CUSTOMER", label: "Geannuleerd (gast)" },
  { value: "CANCELLED_BY_PARTNER", label: "Geannuleerd (partner)" },
  { value: "NO_SHOW", label: "No-show" },
];

export function PartnerBookingsClient() {
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [data, setData] = React.useState<PartnerBookingsPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [accessDenied, setAccessDenied] = React.useState<string | null>(null);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = React.useState<Record<string, string>>({});

  // Inline confirmation state to prevent accidental cancellation or no-show marking
  const [pendingAction, setPendingAction] = React.useState<{
    bookingId: string;
    action: "CANCEL_BY_PARTNER" | "MARK_NO_SHOW";
  } | null>(null);
  const [actionReason, setActionReason] = React.useState("");

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    setAccessDenied(null);
    try {
      const res = await fetch(
        `/api/v1/partner/bookings?status=${encodeURIComponent(statusFilter)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as PartnerBookingsPayload & { error?: { message?: string } };
      if (res.status === 401 || res.status === 403) {
        setAccessDenied(
          json.error?.message ?? "Log in met een partneraccount om reserveringen te bekijken.",
        );
        return;
      }
      if (!res.ok) throw new Error(json.error?.message ?? "Boekingen laden mislukt.");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout bij laden.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleBookingAction(
    bookingId: string,
    action: "MARK_COMPLETED" | "MARK_NO_SHOW" | "CANCEL_BY_PARTNER",
    reason?: string,
  ) {
    setError(null);
    setNotice(null);
    setBusyAction(`${bookingId}-${action}`);
    try {
      const res = await fetch(`/api/v1/partner/bookings/${bookingId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          ...(reason?.trim() ? { reason: reason.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        autoRefund?: { refundedCents?: number } | null;
        refundPending?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Actie mislukt.");
        return;
      }
      setPendingAction(null);
      setActionReason("");

      if (action === "MARK_COMPLETED") {
        setNotice(
          "Bezoek gemarkeerd als afgerond. De gast kan nu een geverifieerde beoordeling achterlaten.",
        );
      } else if (action === "MARK_NO_SHOW") {
        setNotice("Reservering gemarkeerd als no-show.");
      } else if (json.autoRefund?.refundedCents && json.autoRefund.refundedCents > 0) {
        setNotice(
          `Reservering geannuleerd door partner. Automatische terugbetaling van ${formatEuroCents(
            json.autoRefund.refundedCents,
          )} is verwerkt.`,
        );
      } else if (json.refundPending) {
        setNotice(
          "Reservering geannuleerd door partner. De automatische terugbetaling kon niet direct worden uitgevoerd en staat klaar voor handmatige afhandeling.",
        );
      } else {
        setNotice("Reservering geannuleerd door partner.");
      }

      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Boekingsactie mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReviewReply(reviewId: string) {
    const reply = (replyDrafts[reviewId] ?? "").trim();
    if (reply.length < 5) {
      setError("Schrijf minimaal 5 tekens voor je reactie.");
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction(`reply-${reviewId}`);
    try {
      const res = await fetch(`/api/v1/partner/reviews/${reviewId}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reply }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Reactie plaatsen mislukt.");
        return;
      }
      setReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
      setNotice("Reactie geplaatst onder geverifieerde beoordeling.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reactie plaatsen mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  const filteredBookings = React.useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.bookings;
    return data.bookings.filter(
      (b) =>
        b.bookingNumber.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.customerEmail.toLowerCase().includes(q) ||
        b.suiteName.toLowerCase().includes(q) ||
        b.locationName.toLowerCase().includes(q),
    );
  }, [data, searchQuery]);

  const summaryStats = React.useMemo(() => {
    const bookings = data?.bookings ?? [];
    const reviews = data?.reviews ?? [];
    return {
      total: bookings.length,
      confirmed: bookings.filter((b) => b.status === "CONFIRMED").length,
      pendingPayment: bookings.filter((b) => b.status === "PENDING_PAYMENT").length,
      unrepliedReviews: reviews.filter((r) => !r.partnerReply).length,
    };
  }, [data]);

  if (accessDenied) {
    return <PartnerAccessCard message={accessDenied} />;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PartnerPageHeader
        kicker="Gasten & beoordelingen"
        title="Reserveringen & Reviews"
        subtitle="Beheer aankomende gasten, rond bezoeken af om een geverifieerde review-uitnodiging vrij te geven en beantwoord gastbeoordelingen."
      />

      {notice ? (
        <PartnerAlert tone="sage" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? (
        <PartnerAlert tone="terracotta" message={error} onDismiss={() => setError(null)} />
      ) : null}

      {data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <PartnerMetricCard
            label="Getoonde boekingen"
            value={summaryStats.total}
            hint={
              statusFilter === "ALL"
                ? "Binnen alle statussen"
                : `Filter: ${getBookingStatusMeta(statusFilter).label}`
            }
          />
          <PartnerMetricCard
            label="Bevestigd"
            value={summaryStats.confirmed}
            hint="Klaar voor ontvangst of afronding"
            accent={summaryStats.confirmed > 0 ? "sage" : "default"}
          />
          <PartnerMetricCard
            label="Wacht op betaling"
            value={summaryStats.pendingPayment}
            hint="Tijdelijke hold actief"
            accent={summaryStats.pendingPayment > 0 ? "ochre" : "default"}
          />
          <PartnerMetricCard
            label="Onbeantwoorde reviews"
            value={summaryStats.unrepliedReviews}
            hint={`Van ${data.reviews.length} geverifieerde beoordelingen`}
            accent={summaryStats.unrepliedReviews > 0 ? "bronze" : "default"}
          />
        </div>
      ) : null}

      <Card>
        <CardHeader className="space-y-4 border-b border-border/70 pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-xl">
                Boekingen ({filteredBookings.length})
              </CardTitle>
              <CardDescription>
                Zoek direct op gast, e-mail, boekingsnummer of suite.
              </CardDescription>
            </div>
            <div className="w-full sm:w-72">
              <Input
                aria-label="Zoek reservering"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Zoek op naam, e-mail of nummer..."
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === opt.value
                    ? "bg-charcoal text-canvas"
                    : "bg-surface text-charcoal-soft hover:bg-surface-muted hover:text-charcoal"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="space-y-3 pt-5">
          {loading ? (
            <PartnerSkeletonGrid cards={2} />
          ) : filteredBookings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border-strong bg-surface/35 px-5 py-8 text-center">
              <p className="font-serif text-lg text-charcoal">Geen reserveringen gevonden</p>
              <p className="mt-1 text-xs text-ink-muted">
                Pas je zoekterm of statusfilter aan om andere boekingen te bekijken.
              </p>
            </div>
          ) : (
            filteredBookings.map((b) => {
              const statusMeta = getBookingStatusMeta(b.status);
              const isConfirming = pendingAction?.bookingId === b.id;
              const paymentState =
                b.amountPaidCents >= b.totalCents && b.totalCents > 0
                  ? { label: "Volledig betaald", tone: "sage" as const }
                  : b.amountPaidCents > 0
                    ? { label: "Aanbetaling voldaan", tone: "ochre" as const }
                    : { label: "Openstaand", tone: "sand" as const };

              return (
                <div
                  key={b.id}
                  className="space-y-3 rounded-xl border border-border bg-surface/45 p-4 text-sm transition-colors hover:border-border-strong"
                >
                  <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-charcoal">
                          {b.bookingNumber}
                        </span>
                        <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                        <Badge tone={paymentState.tone}>{paymentState.label}</Badge>
                      </div>

                      <p className="font-medium text-charcoal">
                        {b.customerName}
                        <span className="ml-2 font-normal text-ink-muted">
                          {b.customerEmail}
                          {b.customerPhone ? ` · ${b.customerPhone}` : ""}
                        </span>
                      </p>

                      <p className="text-xs text-charcoal-soft">
                        <span className="font-medium text-charcoal">{b.locationName}</span> —{" "}
                        {b.suiteName} ·{" "}
                        <span className="type-numeric">
                          {formatAmsterdamDateTime(new Date(b.guestStartUtc))}
                        </span>{" "}
                        · {formatDutchDuration(b.durationMins)} · {b.guestCount}{" "}
                        {b.guestCount === 1 ? "gast" : "gasten"}
                      </p>

                      {b.notes ? (
                        <p className="text-xs italic text-charcoal-soft">
                          Opmerking: {b.notes}
                        </p>
                      ) : null}

                      {b.invoices && b.invoices.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {b.invoices.map((inv) => (
                            <a
                              key={inv.id}
                              href={`/api/v1/invoices/${inv.id}/pdf`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-[11px] font-medium text-bronze-ink transition-colors hover:border-bronze"
                            >
                              PDF · {inv.invoiceNumber} ({getInvoiceTypeLabel(inv.invoiceType)})
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-col items-start gap-2.5 md:items-end">
                      <div className="md:text-right">
                        <p className="type-numeric font-serif text-xl text-charcoal">
                          {formatEuroCents(b.totalCents)}
                        </p>
                        <p className="type-numeric text-[11px] text-ink-muted">
                          Betaald: {formatEuroCents(b.amountPaidCents)}
                        </p>
                      </div>

                      {b.status === "CONFIRMED" ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={busyAction === `${b.id}-MARK_COMPLETED`}
                            onClick={() => void handleBookingAction(b.id, "MARK_COMPLETED")}
                          >
                            {busyAction === `${b.id}-MARK_COMPLETED` ? "Afronden..." : "Afronden"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPendingAction({ bookingId: b.id, action: "MARK_NO_SHOW" });
                              setActionReason("");
                            }}
                          >
                            No-show
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setPendingAction({ bookingId: b.id, action: "CANCEL_BY_PARTNER" });
                              setActionReason("");
                            }}
                          >
                            Annuleren
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {isConfirming && pendingAction ? (
                    <div className="space-y-2.5 rounded-xl border border-terracotta/35 bg-terracotta-soft/65 p-3.5 text-xs">
                      <p className="font-semibold text-terracotta">
                        {pendingAction.action === "CANCEL_BY_PARTNER"
                          ? "Reservering annuleren als partner?"
                          : "Reservering markeren als no-show?"}
                      </p>
                      <p className="text-charcoal-soft">
                        {pendingAction.action === "CANCEL_BY_PARTNER"
                          ? "De gast ontvangt direct een annuleringsbericht en het betaalde bedrag wordt automatisch teruggestort."
                          : "De reservering wordt gemarkeerd als no-show en de gast ontvangt geen review-uitnodiging."}
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          value={actionReason}
                          onChange={(e) => setActionReason(e.target.value)}
                          placeholder={
                            pendingAction.action === "CANCEL_BY_PARTNER"
                              ? "Optionele reden voor de gast (bijv. technisch onderhoud)..."
                              : "Optionele notitie (intern)..."
                          }
                          className="h-9 bg-surface-elevated text-xs"
                        />
                        <div className="flex shrink-0 gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPendingAction(null);
                              setActionReason("");
                            }}
                          >
                            Terug
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="charcoal"
                            disabled={busyAction === `${b.id}-${pendingAction.action}`}
                            onClick={() =>
                              void handleBookingAction(b.id, pendingAction.action, actionReason)
                            }
                          >
                            {busyAction === `${b.id}-${pendingAction.action}`
                              ? "Verwerken..."
                              : "Bevestigen"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle className="text-xl">
            Geverifieerde gastbeoordelingen ({data?.reviews.length ?? 0})
          </CardTitle>
          <CardDescription>
            Alleen gasten met een afgeronde boeking kunnen een beoordeling achterlaten. Een korte,
            persoonlijke reactie verhoogt het vertrouwen bij nieuwe gasten.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          {!data || data.reviews.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen beoordelingen ontvangen.</p>
          ) : (
            data.reviews.map((r) => {
              const draft = replyDrafts[r.id] ?? "";
              const trimmedLen = draft.trim().length;
              return (
                <div
                  key={r.id}
                  className="space-y-3 rounded-xl border border-border bg-surface/45 p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-charcoal">{r.customerFirstName}</span>
                      <span className="text-xs text-ink-muted">
                        · {r.locationName} ({r.suiteName})
                      </span>
                      <StarRating rating={r.ratingOverall} />
                    </div>
                    <div className="flex items-center gap-2 text-xs text-ink-muted">
                      <span className="font-mono">{r.bookingNumber}</span>
                      <span>·</span>
                      <span>{formatDutchShortDate(r.createdAt)}</span>
                    </div>
                  </div>

                  <p className="leading-relaxed text-charcoal-soft">&ldquo;{r.comment}&rdquo;</p>

                  {r.partnerReply ? (
                    <div className="rounded-lg border border-bronze/30 bg-bronze-soft/45 p-3 text-xs text-charcoal">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <strong className="text-bronze-ink">Jouw reactie</strong>
                        {r.partnerRepliedAt ? (
                          <span className="text-[11px] text-ink-muted">
                            {formatDutchShortDate(r.partnerRepliedAt)}
                          </span>
                        ) : null}
                      </div>
                      <p className="leading-relaxed">{r.partnerReply}</p>
                    </div>
                  ) : (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          value={draft}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                          }
                          placeholder="Schrijf een persoonlijke reactie op deze beoordeling..."
                        />
                        <Button
                          size="sm"
                          disabled={trimmedLen < 5 || busyAction === `reply-${r.id}`}
                          onClick={() => void handleReviewReply(r.id)}
                        >
                          {busyAction === `reply-${r.id}` ? "Plaatsen..." : "Reageer"}
                        </Button>
                      </div>
                      {trimmedLen > 0 && trimmedLen < 5 ? (
                        <p className="text-[11px] text-ink-muted">
                          Nog {5 - trimmedLen} teken(s) nodig om je reactie te plaatsen.
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
