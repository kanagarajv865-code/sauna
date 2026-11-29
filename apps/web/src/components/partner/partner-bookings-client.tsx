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

interface PartnerBookingsPayload {
  bookings: Array<{
    id: string;
    bookingNumber: string;
    status: string;
    locationName: string;
    suiteName: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string | null;
    guestStartUtc: string;
    durationMins: number;
    guestCount: number;
    totalCents: number;
    amountPaidCents: number;
    notes: string | null;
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

export function PartnerBookingsClient() {
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [data, setData] = React.useState<PartnerBookingsPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = React.useState<Record<string, string>>({});

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/partner/bookings?status=${encodeURIComponent(statusFilter)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as PartnerBookingsPayload & { error?: { message?: string } };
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
  ) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/v1/partner/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Actie mislukt.");
      return;
    }
    setNotice("Boekingsstatus bijgewerkt.");
    await loadData();
  }

  async function handleReviewReply(reviewId: string) {
    const reply = (replyDrafts[reviewId] ?? "").trim();
    if (reply.length < 5) return;
    setError(null);
    setNotice(null);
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
    setNotice("Reactie geplaatst onder geverifieerde beoordeling.");
    await loadData();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Reserveringen &amp; Reviews</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Beheer aankomende gasten, rond bezoeken af (opent geverifieerde review-uitnodiging) en reageer op beoordelingen.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
        >
          <option value="ALL">Alle statussen</option>
          <option value="CONFIRMED">Bevestigd</option>
          <option value="PENDING_PAYMENT">Wacht op betaling</option>
          <option value="COMPLETED">Afgerond</option>
          <option value="CANCELLED_BY_CUSTOMER">Geannuleerd door gast</option>
          <option value="CANCELLED_BY_PARTNER">Geannuleerd door partner</option>
          <option value="NO_SHOW">No-show</option>
        </select>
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
          <CardTitle className="text-xl">Boekingen ({data?.bookings.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-sm text-ink-muted">Boekingen laden...</p>
          ) : !data || data.bookings.length === 0 ? (
            <p className="text-sm text-ink-muted">Geen boekingen voor dit filter.</p>
          ) : (
            data.bookings.map((b) => (
              <div
                key={b.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-surface/50 p-4 text-sm md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-charcoal">
                      {b.bookingNumber}
                    </span>
                    <Badge
                      tone={
                        b.status === "CONFIRMED" || b.status === "COMPLETED"
                          ? "sage"
                          : b.status === "PENDING_PAYMENT"
                            ? "ochre"
                            : "terracotta"
                      }
                    >
                      {b.status}
                    </Badge>
                  </div>
                  <p className="font-medium text-charcoal">
                    {b.customerName} ({b.customerEmail}
                    {b.customerPhone ? ` · ${b.customerPhone}` : ""})
                  </p>
                  <p className="text-xs text-ink-muted">
                    {b.locationName} — {b.suiteName} ·{" "}
                    {formatAmsterdamDateTime(new Date(b.guestStartUtc))} · {b.durationMins / 60}u ·{" "}
                    {b.guestCount} gasten
                  </p>
                  {b.notes ? (
                    <p className="text-xs italic text-charcoal-soft">Opmerking: {b.notes}</p>
                  ) : null}
                </div>

                <div className="flex flex-col items-start gap-2 md:items-end">
                  <div className="text-right">
                    <p className="font-serif text-lg text-charcoal">
                      {formatEuroCents(b.totalCents)}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      Betaald: {formatEuroCents(b.amountPaidCents)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {b.status === "CONFIRMED" ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => handleBookingAction(b.id, "MARK_COMPLETED")}
                        >
                          Afronden
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleBookingAction(b.id, "MARK_NO_SHOW")}
                        >
                          No-show
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleBookingAction(b.id, "CANCEL_BY_PARTNER")}
                        >
                          Annuleren
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            Geverifieerde gastbeoordelingen ({data?.reviews.length ?? 0})
          </CardTitle>
          <CardDescription>
            Alleen gasten met een afgeronde boeking kunnen een beoordeling achterlaten.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!data || data.reviews.length === 0 ? (
            <p className="text-sm text-ink-muted">Nog geen beoordelingen ontvangen.</p>
          ) : (
            data.reviews.map((r) => (
              <div
                key={r.id}
                className="space-y-2 rounded-xl border border-border bg-surface/50 p-4 text-sm"
              >
                <div className="flex items-center justify-between">
                  <p className="font-medium text-charcoal">
                    {r.customerFirstName} · {r.locationName} ({r.suiteName}) · ★ {r.ratingOverall}/5
                  </p>
                  <span className="text-xs text-ink-muted">{r.bookingNumber}</span>
                </div>
                <p className="text-charcoal-soft">{r.comment}</p>
                {r.partnerReply ? (
                  <div className="rounded-md border border-bronze/30 bg-bronze-soft/40 p-3 text-xs text-charcoal">
                    <strong>Jouw reactie:</strong> {r.partnerReply}
                  </div>
                ) : (
                  <div className="flex gap-2 pt-1">
                    <Input
                      value={replyDrafts[r.id] ?? ""}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="Schrijf een vriendelijke reactie op deze beoordeling..."
                    />
                    <Button size="sm" onClick={() => handleReviewReply(r.id)}>
                      Reageer
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
