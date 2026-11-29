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
import { formatEuroCents, utcToLocalDateString } from "@privesauna/shared";
import {
  buildReferralShareUrl,
  formatBookingDateRangeAmsterdam,
  formatDurationDutch,
  formatGuestCountDutch,
  getBookingStatusMeta,
  getDefaultRescheduleDate,
  getFirstName,
  getRemainingCents,
  partitionCustomerBookings,
  type CustomerBookingItem,
  type CustomerReferralSummary,
} from "@/lib/account-helpers";
import { authClient } from "@/lib/auth-client";
import { CONSENT_OPEN_EVENT } from "@/lib/consent";
import { CANCELLATION_POLICY_SUMMARY } from "@/lib/storefront-shared";
import { Link, useRouter } from "@/i18n/navigation";
import { VenueVisual } from "@/components/storefront/venue-visual";

type DashboardTab = "bookings" | "referrals" | "privacy";
type BookingFilter = "upcoming" | "past" | "all";
type ActiveBookingPanel =
  | { type: "reschedule"; bookingId: string }
  | { type: "cancel"; bookingId: string }
  | { type: "review"; bookingId: string }
  | null;

interface AvailableSlotOption {
  startUtc: string;
  endUtc: string;
  startLocalTime: string;
  endLocalTime: string;
  durationMins: number;
}

interface AvailabilityResponse {
  availability?: {
    bookable: boolean;
    unavailableReason?: string;
    slots: AvailableSlotOption[];
  };
  error?: { message?: string };
}

const UNAVAILABLE_REASON_NL: Record<string, string> = {
  CLOSED_ON_DATE: "Deze suite is op de gekozen datum gesloten. Kies een andere dag.",
  SUITE_INACTIVE: "Deze suite is momenteel niet beschikbaar voor online verplaatsing.",
  LOCATION_INACTIVE: "Deze locatie is tijdelijk niet boekbaar.",
  CALENDAR_SYNC_UNHEALTHY:
    "Live beschikbaarheid wordt momenteel bijgewerkt. Probeer het later opnieuw.",
};

function addDaysToLocalDate(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split("-").map(Number);
  if (!y || !m || !d) return baseDate;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function AccountDashboard({
  user,
}: {
  user: { name: string; email: string; platformRole: string };
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState<DashboardTab>("bookings");
  const [bookingFilter, setBookingFilter] = React.useState<BookingFilter>("upcoming");
  const filterInitializedRef = React.useRef(false);

  const [bookings, setBookings] = React.useState<CustomerBookingItem[]>([]);
  const [loadingBookings, setLoadingBookings] = React.useState(true);

  // Referral state
  const [referral, setReferral] = React.useState<CustomerReferralSummary | null>(null);
  const [loadingReferral, setLoadingReferral] = React.useState(true);
  const [creatingReferral, setCreatingReferral] = React.useState(false);
  const [copiedType, setCopiedType] = React.useState<"code" | "link" | null>(null);

  // Page-level feedback & busy state
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busyBookingId, setBusyBookingId] = React.useState<string | null>(null);

  // Only one inline card drawer (reschedule / cancel / review) open at a time
  const [activePanel, setActivePanel] = React.useState<ActiveBookingPanel>(null);

  // Cancel confirmation state
  const [cancelReason, setCancelReason] = React.useState("");

  // Reschedule flow state
  const [rescheduleDate, setRescheduleDate] = React.useState("");
  const [rescheduleSlots, setRescheduleSlots] = React.useState<AvailableSlotOption[]>([]);
  const [rescheduleUnavailableMsg, setRescheduleUnavailableMsg] = React.useState<string | null>(
    null,
  );
  const [loadingSlots, setLoadingSlots] = React.useState(false);
  const [selectedSlot, setSelectedSlot] = React.useState<AvailableSlotOption | null>(null);
  const [rescheduleReason, setRescheduleReason] = React.useState("");

  // Verified review composer state
  const [ratingOverall, setRatingOverall] = React.useState(5);
  const [ratingCleanliness, setRatingCleanliness] = React.useState(5);
  const [ratingPrivacy, setRatingPrivacy] = React.useState(5);
  const [ratingFacilities, setRatingFacilities] = React.useState(5);
  const [ratingValue, setRatingValue] = React.useState(5);
  const [reviewComment, setReviewComment] = React.useState("");

  // GDPR deletion & sign-out state
  const [confirmPhrase, setConfirmPhrase] = React.useState("");
  const [deletingAccount, setDeletingAccount] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const todayAmsterdam = React.useMemo(() => utcToLocalDateString(new Date()), []);
  const { upcoming: upcomingBookings, past: pastBookings } = React.useMemo(
    () => partitionCustomerBookings(bookings),
    [bookings],
  );

  const loadBookings = React.useCallback(async () => {
    setLoadingBookings(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/me/bookings", { cache: "no-store" });
      const json = (await res.json()) as {
        bookings?: CustomerBookingItem[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Boekingen laden mislukt.");
      }
      const nextBookings = json.bookings ?? [];
      setBookings(nextBookings);

      if (!filterInitializedRef.current) {
        filterInitializedRef.current = true;
        const { upcoming } = partitionCustomerBookings(nextBookings);
        if (upcoming.length === 0 && nextBookings.length > 0) {
          setBookingFilter("past");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kon boekingen niet ophalen.");
    } finally {
      setLoadingBookings(false);
    }
  }, []);

  const loadReferral = React.useCallback(async () => {
    setLoadingReferral(true);
    try {
      const res = await fetch("/api/v1/referrals", { cache: "no-store" });
      if (!res.ok) {
        return;
      }
      const json = (await res.json()) as {
        referral?: CustomerReferralSummary | null;
      };
      setReferral(json.referral ?? null);
    } catch {
      // Non-blocking: referrals tab still lets the user retry or create a code
    } finally {
      setLoadingReferral(false);
    }
  }, []);

  React.useEffect(() => {
    void loadBookings();
    void loadReferral();
  }, [loadBookings, loadReferral]);

  const activeRescheduleBooking = React.useMemo(() => {
    if (activePanel?.type !== "reschedule") return null;
    return bookings.find((b) => b.id === activePanel.bookingId) ?? null;
  }, [activePanel, bookings]);

  // Fetch live availability whenever the reschedule drawer is open for a booking/date
  React.useEffect(() => {
    if (!activeRescheduleBooking || !rescheduleDate) {
      return;
    }

    const controller = new AbortController();
    setLoadingSlots(true);
    setRescheduleUnavailableMsg(null);
    setSelectedSlot(null);

    const params = new URLSearchParams({
      date: rescheduleDate,
      duration_mins: String(activeRescheduleBooking.durationMins),
    });

    void fetch(
      `/api/v1/suites/${encodeURIComponent(activeRescheduleBooking.suiteId)}/availability?${params.toString()}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (res) => {
        const json = (await res.json()) as AvailabilityResponse;
        if (!res.ok || !json.availability) {
          throw new Error(json.error?.message ?? "Beschikbaarheid kon niet worden opgehaald.");
        }
        const avail = json.availability;
        if (!avail.bookable) {
          setRescheduleSlots([]);
          setRescheduleUnavailableMsg(
            (avail.unavailableReason && UNAVAILABLE_REASON_NL[avail.unavailableReason]) ??
              "Geen vrije tijdsloten beschikbaar op deze datum.",
          );
          return;
        }

        const currentStartMs = new Date(activeRescheduleBooking.guestStartUtc).getTime();
        const filtered = avail.slots.filter(
          (slot) => new Date(slot.startUtc).getTime() !== currentStartMs,
        );
        setRescheduleSlots(filtered);
        if (filtered.length === 0) {
          setRescheduleUnavailableMsg(
            "Er zijn geen andere vrije tijdsloten op deze datum. Kies een andere dag.",
          );
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setRescheduleSlots([]);
        setRescheduleUnavailableMsg(
          err instanceof Error ? err.message : "Beschikbaarheid ophalen mislukt.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingSlots(false);
        }
      });

    return () => controller.abort();
  }, [activeRescheduleBooking, rescheduleDate]);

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

  function toggleReschedulePanel(booking: CustomerBookingItem) {
    setError(null);
    setFeedback(null);
    if (activePanel?.type === "reschedule" && activePanel.bookingId === booking.id) {
      setActivePanel(null);
      return;
    }
    setSelectedSlot(null);
    setRescheduleReason("");
    setRescheduleSlots([]);
    setRescheduleUnavailableMsg(null);
    setRescheduleDate(getDefaultRescheduleDate(booking.guestStartUtc));
    setActivePanel({ type: "reschedule", bookingId: booking.id });
  }

  function toggleCancelPanel(bookingId: string) {
    setError(null);
    setFeedback(null);
    if (activePanel?.type === "cancel" && activePanel.bookingId === bookingId) {
      setActivePanel(null);
      return;
    }
    setCancelReason("");
    setActivePanel({ type: "cancel", bookingId });
  }

  function toggleReviewPanel(bookingId: string) {
    setError(null);
    setFeedback(null);
    if (activePanel?.type === "review" && activePanel.bookingId === bookingId) {
      setActivePanel(null);
      return;
    }
    setRatingOverall(5);
    setRatingCleanliness(5);
    setRatingPrivacy(5);
    setRatingFacilities(5);
    setRatingValue(5);
    setReviewComment("");
    setActivePanel({ type: "review", bookingId });
  }

  async function handleConfirmReschedule(booking: CustomerBookingItem) {
    if (!selectedSlot) return;
    setBusyBookingId(booking.id);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch(`/api/v1/bookings/${encodeURIComponent(booking.id)}/reschedule`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          newGuestStartUtc: selectedSlot.startUtc,
          newGuestEndUtc: selectedSlot.endUtc,
          reason: rescheduleReason.trim() || "Verplaatst door klant via Mijn account",
        }),
      });
      const json = (await res.json()) as {
        priceDeltaCents?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          json.error?.message ??
            "Verplaatsen mislukt. Je oorspronkelijke boeking blijft ongewijzigd.",
        );
      }

      const formatted = formatBookingDateRangeAmsterdam(
        selectedSlot.startUtc,
        selectedSlot.endUtc,
      );
      const deltaNote =
        typeof json.priceDeltaCents === "number" && json.priceDeltaCents !== 0
          ? ` Prijsverschil: ${json.priceDeltaCents > 0 ? "+" : ""}${formatEuroCents(json.priceDeltaCents)}.`
          : "";
      setFeedback(
        `Boeking ${booking.bookingNumber} is verplaatst naar ${formatted.dateLabel} (${formatted.timeRange}).${deltaNote}`,
      );
      setActivePanel(null);
      setSelectedSlot(null);
      await loadBookings();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Verplaatsen mislukt. Je oorspronkelijke boeking blijft ongewijzigd.",
      );
    } finally {
      setBusyBookingId(null);
    }
  }

  async function handleConfirmCancel(booking: CustomerBookingItem) {
    setBusyBookingId(booking.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/bookings/${encodeURIComponent(booking.id)}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reason: cancelReason.trim() || "Geannuleerd door klant via Mijn account",
        }),
      });
      const json = (await res.json()) as {
        refund?: { refundedCents: number } | null;
        refundPending?: boolean;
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
      setFeedback(`Boeking ${booking.bookingNumber} is geannuleerd.${refundText}`);
      setActivePanel(null);
      setCancelReason("");
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Annuleren mislukt.");
    } finally {
      setBusyBookingId(null);
    }
  }

  async function handleReviewSubmit(event: React.FormEvent, booking: CustomerBookingItem) {
    event.preventDefault();
    setBusyBookingId(booking.id);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch("/api/v1/reviews", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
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
      setFeedback(
        `Dank voor je geverifieerde beoordeling voor ${booking.locationName}! Deze is direct zichtbaar op de locatiepagina.`,
      );
      setActivePanel(null);
      setReviewComment("");
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Beoordeling opslaan mislukt.");
    } finally {
      setBusyBookingId(null);
    }
  }

  async function handleCreateReferralCode() {
    setCreatingReferral(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as Partial<CustomerReferralSummary> & {
        created?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.code) {
        throw new Error(json.error?.message ?? "Vriendencode aanmaken mislukt.");
      }
      setReferral({
        code: json.code,
        ownerName: json.ownerName ?? user.name,
        rewardCents: json.rewardCents ?? 1500,
        friendRewardCents: json.friendRewardCents ?? 1500,
        referralCount: json.referralCount ?? 0,
      });
      setFeedback(
        json.created
          ? `Jouw persoonlijke vriendencode ${json.code} staat klaar om te delen.`
          : `Je bestaande vriendencode ${json.code} is opgehaald.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vriendencode aanmaken mislukt.");
    } finally {
      setCreatingReferral(false);
    }
  }

  async function handleCopyReferral(kind: "code" | "link") {
    if (!referral) return;
    const text =
      kind === "code"
        ? referral.code
        : buildReferralShareUrl(
            typeof window !== "undefined" ? window.location.origin : "https://eigensauna.nl",
            referral.code,
          );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => {
        setCopiedType((curr) => (curr === kind ? null : curr));
      }, 2400);
    } catch {
      setError("Kopiëren naar klembord werd geblokkeerd door je browser. Selecteer de code handmatig.");
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    if (upcomingBookings.length > 0) {
      setError(
        "Annuleer of rond eerst je aankomende boekingen af voordat je je account verwijdert.",
      );
      return;
    }
    setDeletingAccount(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/me/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmPhrase: confirmPhrase.trim() }),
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

  function renderBookingCard(b: CustomerBookingItem) {
    const statusMeta = getBookingStatusMeta(b.status);
    const { dateLabel, timeRange } = formatBookingDateRangeAmsterdam(
      b.guestStartUtc,
      b.guestEndUtc,
    );
    const remainingCents = b.remainingCents ?? getRemainingCents(b.totalCents, b.amountPaidCents);
    const isBusy = busyBookingId === b.id;
    const isRescheduling = activePanel?.type === "reschedule" && activePanel.bookingId === b.id;
    const isCancelling = activePanel?.type === "cancel" && activePanel.bookingId === b.id;
    const isReviewing = activePanel?.type === "review" && activePanel.bookingId === b.id;
    const policy =
      CANCELLATION_POLICY_SUMMARY[b.cancellationPolicyType ?? "MODERATE"] ??
      CANCELLATION_POLICY_SUMMARY.MODERATE!;
    const primaryInvoice = b.invoices[0] ?? null;

    return (
      <Card key={b.id} className="overflow-hidden border-border bg-surface-elevated">
        <div className="flex flex-col sm:flex-row">
          <Link
            href={`/sauna/${b.locationSlug}`}
            className="block shrink-0 overflow-hidden border-b border-border/70 sm:w-44 sm:border-b-0 sm:border-r md:w-52"
          >
            <VenueVisual
              slug={b.locationSlug}
              label={`${b.locationName} — ${b.suiteName}`}
              imageUrl={b.coverImageUrl}
              className="h-36 w-full sm:h-full sm:min-h-[190px]"
            />
          </Link>

          <CardContent className="flex flex-1 flex-col justify-between space-y-4 p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                  <span className="font-mono text-xs tabular-nums text-ink-muted">
                    {b.bookingNumber}
                  </span>
                </div>

                <h3 className="font-serif text-xl leading-snug text-charcoal">
                  <Link
                    href={`/sauna/${b.locationSlug}`}
                    className="transition-colors hover:text-bronze"
                  >
                    {b.locationName}
                  </Link>
                </h3>

                <p className="text-sm text-charcoal-soft">
                  {b.suiteName} · <span className="text-ink-muted">{b.locationCity}</span>
                </p>

                <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs tabular-nums text-ink-muted">
                  <div className="inline-flex items-center gap-1.5 text-charcoal-soft font-medium">
                    <dt className="sr-only">Datum</dt>
                    <dd className="capitalize">{dateLabel}</dd>
                  </div>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <div>
                    <dt className="sr-only">Tijdslot</dt>
                    <dd>{timeRange}</dd>
                  </div>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <div>
                    <dt className="sr-only">Duur</dt>
                    <dd>{formatDurationDutch(b.durationMins)}</dd>
                  </div>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <div>
                    <dt className="sr-only">Aantal gasten</dt>
                    <dd>{formatGuestCountDutch(b.guestCount)}</dd>
                  </div>
                </dl>
              </div>

              <div className="flex items-baseline justify-between border-t border-border/60 pt-2.5 sm:block sm:border-t-0 sm:pt-0 sm:text-right">
                <p className="font-serif text-xl tabular-nums text-charcoal">
                  {formatEuroCents(b.totalCents)}
                </p>
                {remainingCents > 0 &&
                (b.status === "PENDING_PAYMENT" || b.status === "CONFIRMED") ? (
                  <p className="text-xs font-medium tabular-nums text-ochre">
                    Openstaand: {formatEuroCents(remainingCents)}
                  </p>
                ) : (
                  <p className="text-xs tabular-nums text-ink-muted">
                    Betaald: {formatEuroCents(b.amountPaidCents)}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
              {b.status === "PENDING_PAYMENT" ? (
                <Button asChild size="sm">
                  <Link href={`/boekingen/${b.id}`}>Betaling afronden</Link>
                </Button>
              ) : null}

              <Button asChild size="sm" variant="outline">
                <Link href={`/boekingen/${b.id}`}>Details &amp; status</Link>
              </Button>

              {primaryInvoice ? (
                <Button asChild size="sm" variant="ghost">
                  <a
                    href={`/api/v1/invoices/${encodeURIComponent(primaryInvoice.id)}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Factuur PDF
                  </a>
                </Button>
              ) : null}

              {b.canReschedule ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isRescheduling ? "charcoal" : "subtle"}
                  disabled={isBusy}
                  onClick={() => toggleReschedulePanel(b)}
                  aria-expanded={isRescheduling}
                >
                  Verplaatsen
                </Button>
              ) : null}

              {b.canCancel ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isCancelling ? "charcoal" : "outline"}
                  disabled={isBusy}
                  onClick={() => toggleCancelPanel(b.id)}
                  aria-expanded={isCancelling}
                >
                  Annuleren
                </Button>
              ) : null}

              {b.canReview ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isReviewing ? "charcoal" : "primary"}
                  disabled={isBusy}
                  onClick={() => toggleReviewPanel(b.id)}
                  aria-expanded={isReviewing}
                >
                  Plaats beoordeling
                </Button>
              ) : null}

              {!b.canCancel && !b.canReschedule ? (
                <Button asChild size="sm" variant="subtle">
                  <Link href={`/sauna/${b.locationSlug}`}>Opnieuw boeken</Link>
                </Button>
              ) : null}

              {b.review ? (
                <Badge tone="sage" className="ml-auto">
                  Beoordeeld ★ {b.review.ratingOverall}/5
                </Badge>
              ) : null}
            </div>

            {isRescheduling ? (
              <div className="space-y-4 rounded-xl border border-border-strong bg-surface/65 p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-serif text-lg text-charcoal">Tijdslot verplaatsen</p>
                    <p className="text-xs text-ink-muted">
                      Kies een nieuwe datum en vrij tijdslot van{" "}
                      {formatDurationDutch(b.durationMins)} voor {b.suiteName}. Je huidige boeking
                      blijft gegarandeerd totdat je bevestigt.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="space-y-1 sm:w-52">
                    <Label htmlFor={`reschedule-date-${b.id}`}>Nieuwe datum</Label>
                    <Input
                      id={`reschedule-date-${b.id}`}
                      type="date"
                      min={todayAmsterdam}
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "Morgen", date: addDaysToLocalDate(todayAmsterdam, 1) },
                      { label: "+3 dagen", date: addDaysToLocalDate(todayAmsterdam, 3) },
                      { label: "+7 dagen", date: addDaysToLocalDate(todayAmsterdam, 7) },
                    ].map((quick) => (
                      <button
                        key={quick.label}
                        type="button"
                        onClick={() => setRescheduleDate(quick.date)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          rescheduleDate === quick.date
                            ? "border-charcoal bg-charcoal text-canvas"
                            : "border-border-strong bg-surface-elevated text-charcoal-soft hover:bg-surface-muted"
                        }`}
                      >
                        {quick.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-charcoal">Beschikbare tijdsloten</p>
                  {loadingSlots ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-10 animate-pulse rounded-lg bg-surface-muted"
                        />
                      ))}
                    </div>
                  ) : rescheduleSlots.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                      {rescheduleSlots.map((slot) => {
                        const isSelected = selectedSlot?.startUtc === slot.startUtc;
                        return (
                          <button
                            key={slot.startUtc}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`rounded-lg border px-3 py-2.5 text-center text-xs font-medium tabular-nums transition-colors ${
                              isSelected
                                ? "border-bronze bg-bronze text-canvas shadow-sm"
                                : "border-border-strong bg-surface-elevated text-charcoal hover:border-bronze hover:bg-bronze-soft/50"
                            }`}
                          >
                            {slot.startLocalTime} – {slot.endLocalTime}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-border bg-surface-elevated px-3.5 py-2.5 text-xs text-ink-muted">
                      {rescheduleUnavailableMsg ??
                        "Geen beschikbare tijdsloten gevonden op deze datum."}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor={`reschedule-reason-${b.id}`}>
                    Opmerking <span className="font-normal text-ink-muted">(optioneel)</span>
                  </Label>
                  <Input
                    id={`reschedule-reason-${b.id}`}
                    value={rescheduleReason}
                    onChange={(e) => setRescheduleReason(e.target.value)}
                    placeholder="Bijv. gewijzigde planning"
                    maxLength={250}
                  />
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!selectedSlot || isBusy}
                    onClick={() => handleConfirmReschedule(b)}
                  >
                    {isBusy ? "Verplaatsen..." : "Bevestig nieuw tijdslot"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => setActivePanel(null)}
                  >
                    Sluiten
                  </Button>
                </div>
              </div>
            ) : null}

            {isCancelling ? (
              <div className="space-y-3.5 rounded-xl border border-terracotta bg-terracotta-soft p-4">
                <div className="space-y-1">
                  <p className="font-serif text-lg text-charcoal">Boeking annuleren?</p>
                  <p className="text-xs leading-relaxed text-charcoal-soft">
                    <strong>{policy.title}:</strong> {policy.summary}
                  </p>
                </div>

                <div className="space-y-1">
                  <Label htmlFor={`cancel-reason-${b.id}`}>
                    Reden van annulering{" "}
                    <span className="font-normal text-ink-muted">(optioneel)</span>
                  </Label>
                  <Input
                    id={`cancel-reason-${b.id}`}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Bijv. verhinderd of andere datum gekozen"
                    maxLength={250}
                  />
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="charcoal"
                    disabled={isBusy}
                    onClick={() => handleConfirmCancel(b)}
                  >
                    {isBusy ? "Bezig met annuleren..." : "Ja, boeking definitief annuleren"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => setActivePanel(null)}
                  >
                    Boeking behouden
                  </Button>
                </div>
              </div>
            ) : null}

            {isReviewing ? (
              <form
                onSubmit={(e) => handleReviewSubmit(e, b)}
                className="space-y-4 rounded-xl border border-border-strong bg-surface/65 p-4"
              >
                <div>
                  <p className="font-serif text-lg text-charcoal">
                    Deel je ervaring bij {b.locationName}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Geverifieerde beoordeling voor {b.suiteName} · helpt andere gasten kiezen in
                    vertrouwen.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {(
                    [
                      ["Algemeen", ratingOverall, setRatingOverall],
                      ["Hygiëne", ratingCleanliness, setRatingCleanliness],
                      ["Privacy", ratingPrivacy, setRatingPrivacy],
                      ["Faciliteiten", ratingFacilities, setRatingFacilities],
                      ["Prijs-kwaliteit", ratingValue, setRatingValue],
                    ] as const
                  ).map(([label, val, setter]) => (
                    <div key={label} className="space-y-1">
                      <Label className="text-xs">{label}</Label>
                      <select
                        value={val}
                        onChange={(e) => setter(Number(e.target.value))}
                        className="h-9 w-full rounded-md border border-border-strong bg-surface-elevated px-2 text-xs text-charcoal"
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
                  <Label htmlFor={`review-comment-${b.id}`}>Toelichting *</Label>
                  <textarea
                    id={`review-comment-${b.id}`}
                    rows={3}
                    required
                    minLength={10}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Hoe was de sfeer, hygiëne en privacy tijdens je bezoek?"
                    className="w-full rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-charcoal placeholder:text-ink-muted focus:border-bronze focus:outline-none focus:ring-2 focus:ring-bronze/20"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={isBusy}>
                    {isBusy ? "Opslaan..." : "Beoordeling publiceren"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => setActivePanel(null)}
                  >
                    Annuleren
                  </Button>
                </div>
              </form>
            ) : null}
          </CardContent>
        </div>
      </Card>
    );
  }

  const nextUpcoming = upcomingBookings[0] ?? null;
  const nextUpcomingDate = nextUpcoming
    ? formatBookingDateRangeAmsterdam(nextUpcoming.guestStartUtc, nextUpcoming.guestEndUtc)
    : null;
  const firstName = getFirstName(user.name);
  const canSubmitDelete =
    !deletingAccount &&
    upcomingBookings.length === 0 &&
    confirmPhrase.trim() === "VERWIJDER MIJN ACCOUNT";

  return (
    <div className="bg-canvas pb-16">
      {/* Quiet-luxury account header band */}
      <section className="border-b border-border bg-surface/65">
        <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-bronze-ink">
                EigenSauna · Mijn account
              </p>
              <h1 className="font-serif text-3xl tracking-tight text-charcoal sm:text-4xl">
                Welkom terug, {firstName}
              </h1>
              <p className="text-sm text-ink-muted">{user.email}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="primary">
                <Link href="/zoeken">Nieuwe sessie boeken</Link>
              </Button>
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

          {/* At-a-glance quiet-luxury summary strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setTab("bookings");
                setBookingFilter("upcoming");
              }}
              className="rounded-xl border border-border bg-surface-elevated/90 px-4 py-3.5 text-left transition-colors hover:border-border-strong"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                Aankomende sessies
              </p>
              <p className="mt-1 font-serif text-2xl tabular-nums text-charcoal">
                {loadingBookings ? "–" : upcomingBookings.length}
              </p>
              <p className="mt-0.5 truncate text-xs text-ink-muted">
                {nextUpcoming && nextUpcomingDate
                  ? `Volgende: ${nextUpcoming.locationName} (${nextUpcomingDate.dateLabel})`
                  : "Nog geen aankomend bezoek gepland"}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setTab("bookings");
                setBookingFilter("past");
              }}
              className="rounded-xl border border-border bg-surface-elevated/90 px-4 py-3.5 text-left transition-colors hover:border-border-strong"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                Eerdere boekingen
              </p>
              <p className="mt-1 font-serif text-2xl tabular-nums text-charcoal">
                {loadingBookings ? "–" : pastBookings.length}
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                Facturen, beoordelingen &amp; herboekingen
              </p>
            </button>

            <button
              type="button"
              onClick={() => setTab("referrals")}
              className="rounded-xl border border-border bg-surface-elevated/90 px-4 py-3.5 text-left transition-colors hover:border-border-strong"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                Vriendenkorting
              </p>
              <p className="mt-1 font-serif text-2xl tabular-nums text-charcoal">
                {loadingReferral
                  ? "–"
                  : referral
                    ? formatEuroCents(referral.rewardCents)
                    : "€ 15,00"}
              </p>
              <p className="mt-0.5 truncate text-xs text-ink-muted">
                {referral
                  ? `Code ${referral.code} · ${referral.referralCount} uitgenodigd`
                  : "Deel jouw persoonlijke € 15 code"}
              </p>
            </button>
          </div>

          {/* Mobile-first scrollable tab rail */}
          <nav
            aria-label="Accountonderdelen"
            role="tablist"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:px-0"
          >
            {(
              [
                {
                  id: "bookings",
                  label: "Boekingen",
                  badge: loadingBookings ? null : String(bookings.length),
                },
                {
                  id: "referrals",
                  label: "Vriendenkorting",
                  badge: referral ? String(referral.referralCount) : "€ 15",
                },
                {
                  id: "privacy",
                  label: "Privacy & AVG",
                  badge: null,
                },
              ] as const
            ).map((item) => {
              const isActive = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "border-charcoal bg-charcoal text-canvas shadow-sm"
                      : "border-border-strong bg-surface-elevated text-charcoal-soft hover:bg-surface-muted"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge !== null ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                        isActive
                          ? "bg-canvas/15 text-canvas"
                          : "bg-surface text-charcoal-soft"
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>
      </section>

      {/* Main dashboard content */}
      <div className="mx-auto max-w-5xl space-y-6 px-4 pt-7 sm:px-6 sm:pt-8">
        {feedback ? (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl border border-sage bg-sage-soft px-4 py-3 text-sm text-charcoal"
          >
            <p className="leading-relaxed">{feedback}</p>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="shrink-0 text-xs font-medium text-sage hover:underline"
            >
              Sluiten
            </button>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-terracotta bg-terracotta-soft px-4 py-3 text-sm text-terracotta"
          >
            <p className="leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 text-xs font-medium text-terracotta hover:underline"
            >
              Sluiten
            </button>
          </div>
        ) : null}

        {tab === "bookings" ? (
          loadingBookings ? (
            <div className="space-y-4" aria-label="Boekingen worden geladen">
              {Array.from({ length: 2 }).map((_, i) => (
                <Card key={i} className="overflow-hidden border-border">
                  <div className="flex flex-col sm:flex-row">
                    <div className="h-36 w-full animate-pulse bg-surface-muted sm:h-48 sm:w-44" />
                    <div className="flex-1 space-y-3 p-5">
                      <div className="h-5 w-36 animate-pulse rounded bg-surface-muted" />
                      <div className="h-6 w-2/3 animate-pulse rounded bg-surface-muted" />
                      <div className="h-4 w-1/2 animate-pulse rounded bg-surface-muted" />
                      <div className="h-9 w-48 animate-pulse rounded bg-surface-muted" />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : bookings.length === 0 ? (
            <Card className="border-border bg-surface-elevated">
              <CardContent className="space-y-4 px-6 py-12 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-bronze-ink">
                  Nog geen reserveringen
                </p>
                <h2 className="font-serif text-2xl text-charcoal sm:text-3xl">
                  Plan jouw eerste privé sauna-ervaring
                </h2>
                <p className="mx-auto max-w-md text-sm leading-relaxed text-ink-muted">
                  Vergelijk geselecteerde privé sauna&apos;s in heel Nederland met live
                  beschikbaarheid, heldere all-in prijzen en gratis verplaatsen of annuleren binnen
                  de voorwaarden.
                </p>
                <div className="pt-2">
                  <Button asChild>
                    <Link href="/zoeken">Vind jouw perfecte privé sauna</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              {/* Upcoming / Past / All sub-filter bar */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div
                  role="group"
                  aria-label="Filter boekingen"
                  className="inline-flex w-full rounded-xl border border-border bg-surface p-1 sm:w-auto"
                >
                  {(
                    [
                      { id: "upcoming", label: "Aankomend", count: upcomingBookings.length },
                      { id: "past", label: "Eerder", count: pastBookings.length },
                      { id: "all", label: "Alles", count: bookings.length },
                    ] as const
                  ).map((option) => {
                    const active = bookingFilter === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setBookingFilter(option.id)}
                        className={`flex-1 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors sm:flex-none ${
                          active
                            ? "bg-surface-elevated text-charcoal shadow-sm"
                            : "text-ink-muted hover:text-charcoal"
                        }`}
                      >
                        {option.label}{" "}
                        <span className="tabular-nums opacity-80">({option.count})</span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-xs text-ink-muted">
                  Tijden worden weergegeven in Nederlandse tijd (CET/CEST).
                </p>
              </div>

              {bookingFilter === "upcoming" ? (
                upcomingBookings.length === 0 ? (
                  <Card className="border-border bg-surface-elevated">
                    <CardContent className="space-y-3 p-8 text-center">
                      <p className="font-serif text-xl text-charcoal">
                        Geen aankomende sessies gepland
                      </p>
                      <p className="text-sm text-ink-muted">
                        Tijd voor een nieuw moment van rust? Bekijk direct vrije tijdsloten.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2 pt-1">
                        <Button asChild size="sm">
                          <Link href="/zoeken">Ontdek locaties</Link>
                        </Button>
                        {pastBookings.length > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setBookingFilter("past")}
                          >
                            Bekijk eerdere boekingen ({pastBookings.length})
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-4">{upcomingBookings.map(renderBookingCard)}</div>
                )
              ) : null}

              {bookingFilter === "past" ? (
                pastBookings.length === 0 ? (
                  <Card className="border-border bg-surface-elevated">
                    <CardContent className="space-y-2 p-8 text-center">
                      <p className="font-serif text-xl text-charcoal">
                        Nog geen eerdere of geannuleerde boekingen
                      </p>
                      <p className="text-sm text-ink-muted">
                        Afgeronde bezoeken verschijnen hier met factuur en reviewmogelijkheid.
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-4">{pastBookings.map(renderBookingCard)}</div>
                )
              ) : null}

              {bookingFilter === "all" ? (
                <div className="space-y-8">
                  {upcomingBookings.length > 0 ? (
                    <section className="space-y-3.5">
                      <div className="flex items-baseline justify-between border-b border-border pb-2">
                        <h2 className="font-serif text-2xl text-charcoal">Aankomende sessies</h2>
                        <span className="text-xs tabular-nums text-ink-muted">
                          {upcomingBookings.length}{" "}
                          {upcomingBookings.length === 1 ? "boeking" : "boekingen"}
                        </span>
                      </div>
                      <div className="space-y-4">{upcomingBookings.map(renderBookingCard)}</div>
                    </section>
                  ) : null}

                  {pastBookings.length > 0 ? (
                    <section className="space-y-3.5">
                      <div className="flex items-baseline justify-between border-b border-border pb-2">
                        <h2 className="font-serif text-2xl text-charcoal">
                          Eerder &amp; geannuleerd
                        </h2>
                        <span className="text-xs tabular-nums text-ink-muted">
                          {pastBookings.length}{" "}
                          {pastBookings.length === 1 ? "boeking" : "boekingen"}
                        </span>
                      </div>
                      <div className="space-y-4">{pastBookings.map(renderBookingCard)}</div>
                    </section>
                  ) : null}
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {tab === "referrals" ? (
          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="border-border bg-surface-elevated lg:col-span-3">
              <CardHeader>
                <Badge tone="bronze" className="w-fit">
                  EigenSauna Vriendenkorting
                </Badge>
                <CardTitle className="pt-2 text-2xl">
                  Geef € 15 cadeau, ontvang € 15 tegoed
                </CardTitle>
                <CardDescription>
                  Deel jouw persoonlijke vriendencode. Je vriend ontvangt direct korting op de
                  eerste privé sauna-boeking en jij ontvangt € 15 tegoed voor je volgende bezoek.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-6">
                {loadingReferral ? (
                  <div className="h-24 animate-pulse rounded-xl bg-surface-muted" />
                ) : referral ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-border-strong bg-surface/70 p-5">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
                        Jouw persoonlijke vriendencode
                      </p>
                      <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="font-mono text-2xl font-semibold tracking-[0.14em] text-charcoal sm:text-3xl">
                          {referral.code}
                        </p>
                        <Badge tone="sage" className="w-fit tabular-nums">
                          {referral.referralCount} uitgenodigd
                        </Badge>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <Button
                        type="button"
                        onClick={() => handleCopyReferral("code")}
                        className="w-full sm:w-auto"
                      >
                        {copiedType === "code" ? "Code gekopieerd" : "Kopieer code"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleCopyReferral("link")}
                        className="w-full sm:w-auto"
                      >
                        {copiedType === "link"
                          ? "Uitnodigingslink gekopieerd"
                          : "Kopieer uitnodigingslink"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 rounded-xl border border-border bg-surface/55 p-5">
                    <p className="text-sm leading-relaxed text-charcoal-soft">
                      Je hebt nog geen persoonlijke vriendencode geactiveerd. Maak er met één klik
                      een aan op naam van <strong>{user.name}</strong>.
                    </p>
                    <Button
                      type="button"
                      disabled={creatingReferral}
                      onClick={handleCreateReferralCode}
                    >
                      {creatingReferral ? "Code aanmaken..." : "Maak mijn vriendencode aan"}
                    </Button>
                  </div>
                )}

                <ol className="grid gap-3 border-t border-border pt-5 text-xs text-charcoal-soft sm:grid-cols-3">
                  <li className="rounded-lg bg-surface/50 p-3.5">
                    <p className="font-semibold text-charcoal">1. Deel je code</p>
                    <p className="mt-1 text-ink-muted">
                      Stuur je code of persoonlijke link door via WhatsApp of e-mail.
                    </p>
                  </li>
                  <li className="rounded-lg bg-surface/50 p-3.5">
                    <p className="font-semibold text-charcoal">2. Vriend boekt</p>
                    <p className="mt-1 text-ink-muted">
                      Je vriend vult de code in bij het afrekenen voor direct{" "}
                      {formatEuroCents(referral?.friendRewardCents ?? 1500)} korting.
                    </p>
                  </li>
                  <li className="rounded-lg bg-surface/50 p-3.5">
                    <p className="font-semibold text-charcoal">3. Samen genieten</p>
                    <p className="mt-1 text-ink-muted">
                      Jij ontvangt {formatEuroCents(referral?.rewardCents ?? 1500)} beloning voor
                      je volgende EigenSauna-sessie.
                    </p>
                  </li>
                </ol>
              </CardContent>
            </Card>

            <Card className="border-border bg-surface/45 lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-xl">Overzicht &amp; cadeaubonnen</CardTitle>
                <CardDescription>
                  Volg je uitnodigingen of geef een EigenSauna cadeaubon met 2 jaar geldigheid.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <dl className="space-y-3 rounded-xl border border-border bg-surface-elevated p-4 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-muted">Uitgenodigde vrienden</dt>
                    <dd className="font-semibold tabular-nums text-charcoal">
                      {referral?.referralCount ?? 0}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-border/60 pt-3">
                    <dt className="text-ink-muted">Korting voor je vriend</dt>
                    <dd className="font-semibold tabular-nums text-charcoal">
                      {formatEuroCents(referral?.friendRewardCents ?? 1500)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-border/60 pt-3">
                    <dt className="text-ink-muted">Jouw beloning</dt>
                    <dd className="font-semibold tabular-nums text-bronze-ink">
                      {formatEuroCents(referral?.rewardCents ?? 1500)}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-xl border border-border bg-surface-elevated p-4 space-y-2.5">
                  <p className="font-medium text-charcoal text-sm">
                    Liever een volledig wellness-cadeau geven?
                  </p>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Een EigenSauna cadeaubon is direct digitaal beschikbaar en 2 jaar geldig bij
                    alle aangesloten privé sauna&apos;s.
                  </p>
                  <Button asChild size="sm" variant="outline" className="w-full">
                    <Link href="/cadeaubon">Bekijk cadeaubonnen</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {tab === "privacy" ? (
          <div className="space-y-6">
            <div className="grid gap-6 md:grid-cols-2">
              <Card className="border-border bg-surface-elevated">
                <CardHeader>
                  <Badge tone="sand" className="w-fit">
                    Art. 15 &amp; 20 AVG
                  </Badge>
                  <CardTitle className="pt-1 text-xl">Gegevens exporteren</CardTitle>
                  <CardDescription>
                    Download een volledig en machineleesbaar overzicht van je accountprofiel,
                    boekingen en geverifieerde beoordelingen in JSON-formaat.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <dl className="space-y-2 rounded-lg border border-border bg-surface/50 p-3.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Naam</dt>
                      <dd className="font-medium text-charcoal">{user.name}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">E-mailadres</dt>
                      <dd className="font-medium text-charcoal">{user.email}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Boekingen in overzicht</dt>
                      <dd className="font-medium tabular-nums text-charcoal">{bookings.length}</dd>
                    </div>
                  </dl>
                  <Button asChild variant="outline" className="w-full sm:w-auto">
                    <a href="/api/v1/me/export" download>
                      Download mijn gegevens (.json)
                    </a>
                  </Button>
                </CardContent>
              </Card>

              <Card className="border-border bg-surface-elevated">
                <CardHeader>
                  <Badge tone="sand" className="w-fit">
                    Cookies &amp; toestemming
                  </Badge>
                  <CardTitle className="pt-1 text-xl">Cookie- en privacyvoorkeuren</CardTitle>
                  <CardDescription>
                    EigenSauna werkt standaard zonder trackingcookies (Consent Mode v2). Pas je
                    voorkeuren voor analytische en marketingcookies op elk moment aan.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Functionele en beveiligingscookies blijven actief zodat je veilig kunt inloggen
                    en reserveren.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
                      }
                    }}
                  >
                    Cookievoorkeuren beheren
                  </Button>
                </CardContent>
              </Card>
            </div>

            <Card className="border-terracotta bg-surface-elevated">
              <CardHeader>
                <Badge tone="terracotta" className="w-fit">
                  Art. 17 AVG · Onomkeerbaar
                </Badge>
                <CardTitle className="pt-1 text-xl">
                  Account verwijderen &amp; anonimiseren
                </CardTitle>
                <CardDescription>
                  Je naam, e-mailadres en telefoonnummer worden direct geanonimiseerd en al je
                  actieve sessies worden beëindigd. Fiscale factuur- en boekingsregels blijven
                  geanonimiseerd bewaard conform de Nederlandse wettelijke bewaarplicht (Art. 17
                  lid 3 AVG).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {upcomingBookings.length > 0 ? (
                  <div className="rounded-xl border border-ochre bg-ochre-soft px-4 py-3 text-xs leading-relaxed text-charcoal">
                    <p className="font-semibold text-ochre">
                      Je hebt nog {upcomingBookings.length} actieve aankomende{" "}
                      {upcomingBookings.length === 1 ? "boeking" : "boekingen"}
                    </p>
                    <p className="mt-1 text-charcoal-soft">
                      Annuleer of rond eerst je aankomende sessie(s) af onder{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setTab("bookings");
                          setBookingFilter("upcoming");
                        }}
                        className="font-medium text-charcoal underline"
                      >
                        Boekingen
                      </button>{" "}
                      voordat je je account definitief kunt verwijderen.
                    </p>
                  </div>
                ) : null}

                <form onSubmit={handleDeleteAccount} className="max-w-md space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="delete-confirm">
                      Typ <strong className="font-mono">VERWIJDER MIJN ACCOUNT</strong> ter
                      bevestiging
                    </Label>
                    <Input
                      id="delete-confirm"
                      value={confirmPhrase}
                      onChange={(e) => setConfirmPhrase(e.target.value)}
                      placeholder="VERWIJDER MIJN ACCOUNT"
                      disabled={upcomingBookings.length > 0 || deletingAccount}
                      autoComplete="off"
                    />
                  </div>
                  <Button type="submit" variant="charcoal" disabled={!canSubmitDelete}>
                    {deletingAccount ? "Account anonimiseren..." : "Account definitief verwijderen"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  );
}
