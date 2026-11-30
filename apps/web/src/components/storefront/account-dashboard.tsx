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

const STATUS_TONE: Record<string, "sage" | "bronze" | "ochre" | "terracotta" | "sand"> = {
  CONFIRMED: "sage",
  COMPLETED: "sage",
  PENDING_PAYMENT: "ochre",
  CANCELLED_BY_CUSTOMER: "sand",
  CANCELLED_BY_PARTNER: "terracotta",
  CANCELLED_BY_ADMIN: "terracotta",
  EXPIRED: "terracotta",
  NO_SHOW: "terracotta",
  REFUNDED: "bronze",
};

export function AccountDashboard({
  user,
}: {
  user: { name: string; email: string; platformRole: string };
}) {
  const t = useTranslations("account");
  const bookingT = useTranslations("booking");
  const navT = useTranslations("nav");
  const searchT = useTranslations("search");
  const homeT = useTranslations("home");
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
        setError(res.error.message ?? t("signOutError"));
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError(t("signOutError"));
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
          setError(json.error?.message ?? t("loadError"));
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
  }, [t]);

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
        throw new Error(json.error?.message ?? t("cancelError"));
      }
      let refundText = "";
      if (json.refundPending) {
        refundText = t("refundPendingPart");
      } else if (json.refund && json.refund.refundedCents > 0) {
        refundText = t("refundPart", { amount: formatEuroCents(json.refund.refundedCents) });
      }
      setFeedback(`${t("cancelledFeedback")}${refundText}`);
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cancelError"));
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
        throw new Error(json.error?.message ?? t("reviewError"));
      }
      setFeedback(t("reviewSuccess"));
      setReviewBookingId(null);
      setReviewComment("");
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("reviewError"));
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
        throw new Error(json.error?.message ?? t("deleteError"));
      }
      await authClient.signOut().catch(() => undefined);
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("deleteError"));
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Badge tone="bronze">{t("eyebrow")}</Badge>
          <h1 className="mt-2 break-words font-serif text-2xl text-charcoal sm:text-3xl">
            {t("welcome", { name: user.name })}
          </h1>
          <p className="break-all text-sm text-ink-muted">{user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Accountonderdelen" className="flex flex-wrap gap-2">
            {(
              [
                { id: "bookings", label: t("tabBookings", { count: bookings.length }) },
                { id: "privacy", label: t("tabPrivacy") },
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
                  className="min-h-[44px]"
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
            className="min-h-[44px]"
            variant="outline"
            disabled={signingOut}
            onClick={handleSignOut}
          >
            {signingOut ? "…" : navT("signOut")}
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
            {bookings.map((b) => {
              const statusKey = `status_${b.status}`;
              const statusLabel = bookingT.has(statusKey)
                ? bookingT(statusKey)
                : bookingT("statusUnknown");
              const statusTone = STATUS_TONE[b.status] ?? ("sand" as const);
              return (
                <Card key={b.id}>
                  <CardContent className="space-y-4 p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={statusTone}>{statusLabel}</Badge>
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
                          {searchT("hours", {
                            count:
                              b.durationMins % 60 === 0
                                ? b.durationMins / 60
                                : Number((b.durationMins / 60).toFixed(1)),
                          })}{" "}
                          · {b.guestCount}{" "}
                          {b.guestCount === 1 ? homeT("guestSingular") : homeT("guestPlural")}
                        </p>
                      </div>

                      <div className="shrink-0 text-left sm:text-right">
                        <p className="font-serif text-xl text-charcoal">
                          {formatEuroCents(b.totalCents)}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {t("paidLabel", { amount: formatEuroCents(b.amountPaidCents) })}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                      <Button asChild size="sm" variant="outline" className="min-h-[44px]">
                        <Link href={`/boekingen/${b.id}`}>{t("detailsCta")}</Link>
                      </Button>
                      {b.canCancel ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[44px]"
                          disabled={busyId === b.id}
                          onClick={() => handleCancelBooking(b.id)}
                        >
                          {busyId === b.id ? t("cancelling") : t("cancelCta")}
                        </Button>
                      ) : null}
                      {b.canReview ? (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-[44px]"
                          onClick={() =>
                            setReviewBookingId((prev) => (prev === b.id ? null : b.id))
                          }
                        >
                          {t("leaveReview")}
                        </Button>
                      ) : null}
                      {b.review ? (
                        <Badge tone="sage">
                          {t("reviewedBadge", { rating: b.review.ratingOverall })}
                        </Badge>
                      ) : null}
                    </div>

                    {reviewBookingId === b.id ? (
                      <form
                        onSubmit={handleReviewSubmit}
                        className="space-y-4 rounded-lg border border-border bg-surface/60 p-4"
                      >
                        <p className="font-medium text-charcoal">
                          {t("reviewHeading", { location: b.locationName, suite: b.suiteName })}
                        </p>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                          {(
                            [
                              ["overall", t("ratingOverall"), ratingOverall, setRatingOverall],
                              [
                                "cleanliness",
                                t("ratingCleanliness"),
                                ratingCleanliness,
                                setRatingCleanliness,
                              ],
                              ["privacy", t("ratingPrivacy"), ratingPrivacy, setRatingPrivacy],
                              [
                                "facilities",
                                t("ratingFacilities"),
                                ratingFacilities,
                                setRatingFacilities,
                              ],
                              ["value", t("ratingValue"), ratingValue, setRatingValue],
                            ] as const
                          ).map(([key, label, val, setter]) => (
                            <div key={key} className="min-w-0 space-y-1">
                              <Label htmlFor={`review-${key}-${b.id}`} className="text-xs">
                                {label}
                              </Label>
                              <select
                                id={`review-${key}-${b.id}`}
                                value={val}
                                onChange={(e) => setter(Number(e.target.value))}
                                className="h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:text-xs"
                              >
                                {[5, 4, 3, 2, 1].map((n) => (
                                  <option key={n} value={n}>
                                    {n} / 5
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`review-comment-${b.id}`}>{t("reviewCommentLabel")}</Label>
                          <textarea
                            id={`review-comment-${b.id}`}
                            rows={3}
                            required
                            minLength={10}
                            value={reviewComment}
                            onChange={(e) => setReviewComment(e.target.value)}
                            placeholder={t("reviewCommentPlaceholder")}
                            className="w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-base text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:text-sm"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            className="min-h-[44px]"
                            disabled={busyId === b.id}
                          >
                            {busyId === b.id ? t("saving") : t("publishReview")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-[44px]"
                            onClick={() => setReviewBookingId(null)}
                          >
                            {t("cancelAction")}
                          </Button>
                        </div>
                      </form>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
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
              <CardTitle>{t("exportTitle")}</CardTitle>
              <CardDescription>{t("exportBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                asChild
                variant="outline"
                className="h-auto min-h-11 w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto"
              >
                <a href="/api/v1/me/export" download>
                  {t("exportCta")}
                </a>
              </Button>
            </CardContent>
          </Card>

          <Card className="min-w-0 border-terracotta/40">
            <CardHeader>
              <CardTitle>{t("deleteTitle")}</CardTitle>
              <CardDescription>{t("deleteBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleDeleteAccount} className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="delete-confirm">{t("deletePrompt")}</Label>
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
                  {deletingAccount ? t("deleting") : t("deleteCta")}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
