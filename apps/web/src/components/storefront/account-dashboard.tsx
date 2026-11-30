"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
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
import { formatAmsterdamDateTime } from "@privesauna/shared/format";
import { formatEuroCents } from "@privesauna/shared/money";
import { authClient } from "@/lib/auth-client";
import { getNextRovingIndex } from "@/lib/a11y";
import { Link, useRouter } from "@/i18n/navigation";
import {
  classifyApiError,
  isOfflineOrServerError,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import { formatDurationNl } from "@/lib/storefront-shared";
import {
  AccountBookingsSkeleton,
  ApiErrorState,
  EmptyBookingsState,
} from "./states";

interface CustomerBookingItem {
  id: string;
  bookingNumber: string;
  status: string;
  locationSlug: string;
  locationName: string;
  locationCity: string;
  suiteName: string;
  guestStartUtc: string;
  guestEndUtc: string;
  durationMins: number;
  guestCount: number;
  totalCents: number;
  amountPaidCents: number;
  canCancel: boolean;
  canReview: boolean;
  review: { id: string; ratingOverall: number; comment: string } | null;
  invoices: Array<{ id: string; invoiceNumber: string; invoiceType: string; totalCents: number }>;
}

export function AccountDashboard({
  user,
}: {
  user: { name: string; email: string; platformRole: string };
}) {
  const router = useRouter();
  const tLoading = useTranslations("states.loading");
  const [tab, setTab] = React.useState<"bookings" | "privacy">("bookings");
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const [bookings, setBookings] = React.useState<CustomerBookingItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadErrorKind, setLoadErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Verified review composer state
  const [reviewBookingId, setReviewBookingId] = React.useState<string | null>(null);
  const [ratingOverall, setRatingOverall] = React.useState(5);
  const [ratingCleanliness, setRatingCleanliness] = React.useState(5);
  const [ratingPrivacy, setRatingPrivacy] = React.useState(5);
  const [ratingFacilities, setRatingFacilities] = React.useState(5);
  const [ratingValue, setRatingValue] = React.useState(5);
  const [reviewComment, setReviewComment] = React.useState("");

  // GDPR deletion state
  const [confirmPhrase, setConfirmPhrase] = React.useState("");
  const [deletingAccount, setDeletingAccount] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    setError(null);
    try {
      const res = await authClient.signOut();
      if (res?.error) {
        setError(res.error.message ?? "Uitloggen mislukt.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Uitloggen mislukt.");
    } finally {
      setSigningOut(false);
    }
  }

  const loadBookings = React.useCallback(async () => {
    setLoading(true);
    setLoadErrorKind(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/me/bookings", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as {
        bookings?: CustomerBookingItem[];
        error?: { message?: string };
      };
      if (!res.ok) {
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        setLoadErrorKind(kind);
        if (!isOfflineOrServerError(kind)) {
          setError(json.error?.message ?? "Boekingen laden mislukt.");
        }
        return;
      }
      setBookings(json.bookings ?? []);
    } catch (err) {
      setLoadErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  async function handleCancelBooking(bookingId: string) {
    setBusyId(bookingId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/bookings/${bookingId}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Geannuleerd door klant via Mijn account" }),
      });
      const json = (await res.json()) as {
        refund?: { refundedCents: number } | null;
        refundPending?: boolean;
        refundDecision?: { refundableCents: number; ruleApplied: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Annuleren mislukt.");
      }
      let refundText = "";
      if (json.refundPending) {
        refundText = " Je terugbetaling wordt handmatig verwerkt.";
      } else if (json.refund && json.refund.refundedCents > 0) {
        refundText = ` Terugbetaling: ${formatEuroCents(json.refund.refundedCents)}.`;
      }
      setFeedback(`Boeking is geannuleerd.${refundText}`);
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Annuleren mislukt.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReviewSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!reviewBookingId) return;
    setBusyId(reviewBookingId);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch("/api/v1/reviews", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bookingId: reviewBookingId,
          ratingOverall,
          ratingCleanliness,
          ratingPrivacy,
          ratingFacilities,
          ratingValue,
          comment: reviewComment.trim(),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Beoordeling opslaan mislukt.");
      }
      setFeedback("Dank voor je geverifieerde beoordeling! Deze staat nu op de locatiepagina.");
      setReviewBookingId(null);
      setReviewComment("");
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Beoordeling opslaan mislukt.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setDeletingAccount(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/me/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmPhrase }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Account verwijderen mislukt.");
      }
      await authClient.signOut().catch(() => undefined);
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account verwijderen mislukt.");
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Badge tone="bronze">Mijn account</Badge>
          <h1 className="mt-2 break-words font-serif text-2xl text-charcoal sm:text-3xl">
            Welkom, {user.name}
          </h1>
          <p className="break-all text-sm text-ink-muted">{user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Accountonderdelen" className="flex flex-wrap gap-2">
            {(
              [
                { id: "bookings", label: `Mijn boekingen (${bookings.length})` },
                { id: "privacy", label: "Privacy & GDPR" },
              ] as const
            ).map((item, index) => {
              const selected = tab === item.id;
              return (
                <Button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  id={`account-tab-${item.id}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`account-panel-${item.id}`}
                  tabIndex={selected ? 0 : -1}
                  type="button"
                  size="sm"
                  variant={selected ? "charcoal" : "outline"}
                  onClick={() => setTab(item.id)}
                  onKeyDown={(e) => {
                    const nextIdx = getNextRovingIndex(e.key, index, 2, "horizontal");
                    if (nextIdx === null) return;
                    e.preventDefault();
                    const nextTab = nextIdx === 0 ? "bookings" : "privacy";
                    setTab(nextTab);
                    tabRefs.current[nextIdx]?.focus();
                  }}
                >
                  {item.label}
                </Button>
              );
            })}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={signingOut}
            onClick={handleSignOut}
          >
            {signingOut ? "Uitloggen..." : "Uitloggen"}
          </Button>
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-sage/40 bg-sage-soft px-4 py-3 text-sm text-charcoal"
        >
          {feedback}
        </div>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta"
        >
          {error}
        </div>
      ) : null}

      {tab === "bookings" ? (
        <div
          id="account-panel-bookings"
          role="tabpanel"
          aria-labelledby="account-tab-bookings"
        >
        {loading ? (
          <AccountBookingsSkeleton label={tLoading("account")} />
        ) : loadErrorKind && isOfflineOrServerError(loadErrorKind) ? (
          <ApiErrorState
            kind={loadErrorKind}
            variant="panel"
            retrying={loading}
            onRetry={() => void loadBookings()}
            secondaryHref="/zoeken"
          />
        ) : bookings.length === 0 ? (
          <EmptyBookingsState />
        ) : (
          <div className="space-y-4">
            {bookings.map((b) => (
              <Card key={b.id}>
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={b.status === "CONFIRMED" || b.status === "COMPLETED" ? "sage" : "sand"}>
                          {b.status}
                        </Badge>
                        <span className="break-all font-mono text-xs text-ink-muted">
                          {b.bookingNumber}
                        </span>
                      </div>
                      <h2 className="font-serif text-xl text-charcoal">
                        <Link href={`/sauna/${b.locationSlug}`} className="hover:text-bronze">
                          {b.locationName}
                        </Link>
                      </h2>
                      <p className="text-xs text-ink-muted">
                        {b.suiteName} · {b.locationCity} ·{" "}
                        {formatAmsterdamDateTime(new Date(b.guestStartUtc))} ·{" "}
                        {formatDurationNl(b.durationMins)} · {b.guestCount}{" "}
                        {b.guestCount === 1 ? "persoon" : "personen"}
                      </p>
                    </div>

                    <div className="shrink-0 text-left sm:text-right">
                      <p className="font-serif text-xl text-charcoal">
                        {formatEuroCents(b.totalCents)}
                      </p>
                      <p className="text-xs text-ink-muted">
                        Betaald: {formatEuroCents(b.amountPaidCents)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/boekingen/${b.id}`}>Details &amp; factuur</Link>
                    </Button>
                    {b.canCancel ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === b.id}
                        onClick={() => handleCancelBooking(b.id)}
                      >
                        {busyId === b.id ? "Annuleren..." : "Annuleer boeking"}
                      </Button>
                    ) : null}
                    {b.canReview ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          setReviewBookingId((prev) => (prev === b.id ? null : b.id))
                        }
                      >
                        Plaats geverifieerde review
                      </Button>
                    ) : null}
                    {b.review ? (
                      <Badge tone="sage">Beoordeeld ★ {b.review.ratingOverall}/5</Badge>
                    ) : null}
                  </div>

                  {reviewBookingId === b.id ? (
                    <form
                      onSubmit={handleReviewSubmit}
                      className="space-y-4 rounded-lg border border-border bg-surface/60 p-4"
                    >
                      <p className="font-medium text-charcoal">
                        Deel je ervaring bij {b.locationName} ({b.suiteName})
                      </p>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        {(
                          [
                            ["overall", "Algemeen", ratingOverall, setRatingOverall],
                            ["cleanliness", "Hygiëne", ratingCleanliness, setRatingCleanliness],
                            ["privacy", "Privacy", ratingPrivacy, setRatingPrivacy],
                            ["facilities", "Faciliteiten", ratingFacilities, setRatingFacilities],
                            ["value", "Prijs-kwaliteit", ratingValue, setRatingValue],
                          ] as const
                        ).map(([key, label, val, setter]) => {
                          const selectId = `review-${key}-${b.id}`;
                          return (
                            <div key={key} className="min-w-0 space-y-1">
                              <Label htmlFor={selectId} className="text-xs">
                                {label}
                              </Label>
                              <select
                                id={selectId}
                                value={val}
                                onChange={(e) => setter(Number(e.target.value))}
                                className="h-9 w-full min-w-0 rounded-md border border-border-strong bg-surface-elevated px-2 text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                              >
                                {[5, 4, 3, 2, 1].map((n) => (
                                  <option key={n} value={n}>
                                    {n} / 5
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`review-comment-${b.id}`}>Toelichting *</Label>
                        <textarea
                          id={`review-comment-${b.id}`}
                          rows={3}
                          required
                          minLength={10}
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="Hoe was de sfeer, hygiëne en privacy tijdens je bezoek?"
                          className="w-full rounded-md border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" size="sm" disabled={busyId === b.id}>
                          {busyId === b.id ? "Opslaan..." : "Beoordeling publiceren"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setReviewBookingId(null)}
                        >
                          Annuleren
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        </div>
      ) : (
        <div
          id="account-panel-privacy"
          role="tabpanel"
          aria-labelledby="account-tab-privacy"
          className="grid gap-6 md:grid-cols-2"
        >
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Gegevens exporteren (AVG / GDPR)</CardTitle>
              <CardDescription>
                Download een volledig overzicht van je profiel, boekingen en beoordelingen in
                JSON-formaat (Art. 15 &amp; 20 AVG).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                asChild
                variant="outline"
                className="h-auto min-h-11 w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto"
              >
                <a href="/api/v1/me/export" download>
                  Download mijn gegevens (.json)
                </a>
              </Button>
            </CardContent>
          </Card>

          <Card className="min-w-0 border-terracotta/40">
            <CardHeader>
              <CardTitle>Account verwijderen / anonimiseren</CardTitle>
              <CardDescription>
                Je persoonsgegevens worden direct geanonimiseerd en al je sessies worden beëindigd.
                Fiscale factuur- en boekingsregels blijven geanonimiseerd bewaard conform de
                Nederlandse bewaarplicht (Art. 17 lid 3 AVG).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleDeleteAccount} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="delete-confirm">
                    Typ <strong>VERWIJDER MIJN ACCOUNT</strong> ter bevestiging
                  </Label>
                  <Input
                    id="delete-confirm"
                    value={confirmPhrase}
                    onChange={(e) => setConfirmPhrase(e.target.value)}
                    placeholder="VERWIJDER MIJN ACCOUNT"
                  />
                </div>
                <Button
                  type="submit"
                  variant="charcoal"
                  className="h-auto min-h-11 w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto"
                  disabled={deletingAccount || confirmPhrase !== "VERWIJDER MIJN ACCOUNT"}
                >
                  {deletingAccount ? "Anonimiseren..." : "Account definitief verwijderen"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
