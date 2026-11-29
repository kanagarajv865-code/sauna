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
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";
import { Link, useRouter } from "@/i18n/navigation";
import { CANCELLATION_POLICY_SUMMARY } from "@/lib/storefront-shared";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

interface HoldPayload {
  id: string;
  status: string;
  suiteId: string;
  suiteName: string;
  locationSlug: string;
  locationName: string;
  locationCity: string;
  cancellationPolicyType: string;
  depositBps: number;
  guestStartUtc: string;
  guestEndUtc: string;
  durationMins: number;
  guestCount: number;
  totalCents: number;
  pricing: {
    baseDurationPriceCents?: number;
    extraGuestsCents?: number;
    extrasCents?: number;
    vatCents?: number;
    totalCents?: number;
  };
  expiresAtUtc: string;
  remainingSeconds: number;
  booking: { id: string; bookingNumber: string; status: string } | null;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function CheckoutFunnel({
  holdId,
  initialUser,
}: {
  holdId: string;
  initialUser: { name: string; email: string } | null;
}) {
  const router = useRouter();
  const [hold, setHold] = React.useState<HoldPayload | null>(null);
  const [remainingSeconds, setRemainingSeconds] = React.useState<number>(0);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [customerName, setCustomerName] = React.useState<string>(initialUser?.name ?? "");
  const [customerEmail, setCustomerEmail] = React.useState<string>(initialUser?.email ?? "");
  const [customerPhone, setCustomerPhone] = React.useState<string>("");
  const [notes, setNotes] = React.useState<string>("");
  const [acceptedTerms, setAcceptedTerms] = React.useState<boolean>(false);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [releasing, setReleasing] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    const token =
      typeof window !== "undefined" ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) : null;

    fetch(`/api/v1/holds/${encodeURIComponent(holdId)}`, {
      cache: "no-store",
      headers: token ? { "x-session-token": token } : {},
    })
      .then(async (res) => {
        const json = (await res.json()) as {
          hold?: HoldPayload;
          error?: { message?: string };
        };
        if (!res.ok || !json.hold) {
          throw new Error(json.error?.message ?? "Tijdslot kon niet worden geladen.");
        }
        return json.hold;
      })
      .then((loaded) => {
        if (!active) return;
        setHold(loaded);
        setRemainingSeconds(loaded.remainingSeconds);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "Tijdslot niet gevonden.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [holdId]);

  React.useEffect(() => {
    if (!hold || hold.status !== "ACTIVE") return;
    const expiresMs = new Date(hold.expiresAtUtc).getTime();
    const timer = window.setInterval(() => {
      const next = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next <= 0) {
        setHold((prev) => (prev ? { ...prev, status: "EXPIRED" } : prev));
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hold]);

  async function handleCheckoutSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!hold || hold.status !== "ACTIVE") return;
    if (!acceptedTerms) {
      setSubmitError("Ga akkoord met de voorwaarden en het annuleringsbeleid om verder te gaan.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const sessionToken =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) ?? undefined
          : undefined;

      const bookingRes = await fetch("/api/v1/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `book-${hold.id}`,
        },
        body: JSON.stringify({
          holdId: hold.id,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(sessionToken ? { sessionToken } : {}),
        }),
      });
      const bookingJson = (await bookingRes.json()) as {
        booking?: { id: string; bookingNumber: string };
        error?: { message?: string };
      };
      if (!bookingRes.ok || !bookingJson.booking) {
        throw new Error(bookingJson.error?.message ?? "Boeking aanmaken mislukt.");
      }

      const paymentRes = await fetch(`/api/v1/bookings/${bookingJson.booking.id}/payments`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `pay-${bookingJson.booking.id}-initial`,
        },
        body: JSON.stringify(sessionToken ? { sessionToken } : {}),
      });
      const paymentJson = (await paymentRes.json()) as {
        payment?: { id: string; checkoutUrl: string | null };
        error?: { message?: string };
      };
      if (!paymentRes.ok || !paymentJson.payment) {
        throw new Error(paymentJson.error?.message ?? "Betaling starten mislukt.");
      }

      if (paymentJson.payment.checkoutUrl) {
        window.location.assign(paymentJson.payment.checkoutUrl);
      } else {
        router.push(`/boekingen/${bookingJson.booking.id}`);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Afrekenen mislukt.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReleaseHold() {
    if (!hold) return;
    setReleasing(true);
    try {
      const token =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY)
          : null;
      await fetch(`/api/v1/holds/${encodeURIComponent(hold.id)}`, {
        method: "DELETE",
        headers: token ? { "x-session-token": token } : {},
      });
      router.push(`/sauna/${hold.locationSlug}`);
    } finally {
      setReleasing(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center text-sm text-ink-muted">
        Gereserveerd tijdslot wordt geladen...
      </div>
    );
  }

  if (loadError || !hold) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <Card>
          <CardHeader>
            <CardTitle>Tijdslot niet beschikbaar</CardTitle>
            <CardDescription>{loadError ?? "Dit tijdslot bestaat niet meer."}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/zoeken">Terug naar zoeken</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (hold.booking) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <Card>
          <CardHeader>
            <Badge tone="sage" className="w-fit">
              Boeking aangemaakt
            </Badge>
            <CardTitle>Boeking {hold.booking.bookingNumber}</CardTitle>
            <CardDescription>
              Dit tijdslot is al omgezet in een boeking ({hold.booking.status}).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href={`/boekingen/${hold.booking.id}`}>Ga naar boekingsstatus</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isExpired = hold.status !== "ACTIVE" || remainingSeconds <= 0;
  const policy =
    CANCELLATION_POLICY_SUMMARY[hold.cancellationPolicyType] ??
    CANCELLATION_POLICY_SUMMARY.MODERATE!;
  const depositDueCents =
    hold.depositBps > 0 ? Math.round((hold.totalCents * hold.depositBps) / 10_000) : 0;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div
        className={`mb-6 flex flex-col gap-2 rounded-xl border px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
          isExpired
            ? "border-terracotta/50 bg-terracotta-soft"
            : remainingSeconds < 120
              ? "border-ochre/60 bg-ochre-soft"
              : "border-bronze/40 bg-bronze-soft/60"
        }`}
      >
        <div>
          <p className="text-sm font-medium text-charcoal">
            {isExpired
              ? "Dit tijdslot is verlopen en weer vrijgegeven"
              : "Jouw tijdslot is exclusief voor jou vastgehouden"}
          </p>
          <p className="text-xs text-charcoal-soft">
            {isExpired
              ? "Kies opnieuw een vrij moment op de locatiepagina."
              : "Rond je gegevens en betaling af voordat de timer afloopt."}
          </p>
        </div>
        <div className="type-numeric font-mono text-2xl font-semibold tracking-tight text-charcoal" aria-live="polite">
          {formatCountdown(remainingSeconds)}
        </div>
      </div>

      {isExpired ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-charcoal-soft">
              De reserveringstijd voor {hold.suiteName} bij {hold.locationName} is verstreken.
            </p>
            <Button asChild>
              <Link href={`/sauna/${hold.locationSlug}`}>Kies een nieuw tijdslot</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl">Jouw gegevens</CardTitle>
              <CardDescription>
                Je ontvangt direct je boekingsnummer en bevestiging op dit e-mailadres.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCheckoutSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="checkout-name">Volledige naam *</Label>
                  <Input
                    id="checkout-name"
                    required
                    minLength={2}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Voor- en achternaam"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-email">E-mailadres *</Label>
                  <Input
                    id="checkout-email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="naam@voorbeeld.nl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-phone">Telefoonnummer (optioneel)</Label>
                  <Input
                    id="checkout-phone"
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="06 12345678"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-notes">Opmerkingen voor de locatie (optioneel)</Label>
                  <textarea
                    id="checkout-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Bijv. speciale gelegenheid of aankomstvraag"
                    className="w-full rounded-md border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-surface/50 p-3.5 text-xs text-charcoal-soft">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--ps-bronze)]"
                  />
                  <span>
                    Ik ga akkoord met de voorwaarden van EigenSauna en het annuleringsbeleid van{" "}
                    <strong className="text-charcoal">{hold.locationName}</strong> ({policy.title}:{" "}
                    {policy.summary}).
                  </span>
                </label>

                {submitError ? (
                  <div className="rounded-md border border-terracotta/40 bg-terracotta-soft px-3.5 py-2.5 text-xs text-terracotta">
                    {submitError}
                  </div>
                ) : null}

                <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                  <Button type="submit" size="lg" className="flex-1" disabled={submitting}>
                    {submitting
                      ? "Doorsturen naar betaling..."
                      : depositDueCents > 0
                        ? `Betaal aanbetaling (${formatEuroCents(depositDueCents)})`
                        : `Ga naar betalen (${formatEuroCents(hold.totalCents)})`}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={releasing || submitting}
                    onClick={handleReleaseHold}
                  >
                    Tijdslot vrijgeven
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="bg-surface/60">
            <CardHeader>
              <Badge tone="bronze" className="w-fit">
                Overzicht
              </Badge>
              <CardTitle className="text-xl">{hold.locationName}</CardTitle>
              <CardDescription>
                {hold.suiteName} · {hold.locationCity}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <dl className="space-y-2 border-b border-border pb-4 text-xs">
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Aankomst</dt>
                  <dd className="font-medium text-charcoal">
                    {formatAmsterdamDateTime(new Date(hold.guestStartUtc))}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Duur</dt>
                  <dd className="font-medium text-charcoal">{hold.durationMins / 60} uur</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Gasten</dt>
                  <dd className="font-medium text-charcoal">
                    {hold.guestCount} {hold.guestCount === 1 ? "persoon" : "personen"}
                  </dd>
                </div>
              </dl>

              <div className="type-numeric space-y-1.5 text-xs">
                {hold.pricing.baseDurationPriceCents !== undefined ? (
                  <div className="flex justify-between text-charcoal-soft">
                    <span>Basisprijs</span>
                    <span>{formatEuroCents(hold.pricing.baseDurationPriceCents)}</span>
                  </div>
                ) : null}
                {hold.pricing.extraGuestsCents ? (
                  <div className="flex justify-between text-charcoal-soft">
                    <span>Extra gasten</span>
                    <span>{formatEuroCents(hold.pricing.extraGuestsCents)}</span>
                  </div>
                ) : null}
                {hold.pricing.extrasCents ? (
                  <div className="flex justify-between text-charcoal-soft">
                    <span>Extra&apos;s</span>
                    <span>{formatEuroCents(hold.pricing.extrasCents)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-border pt-2 text-sm font-medium text-charcoal">
                  <span>Totaal (incl. 21% BTW)</span>
                  <span className="type-price text-2xl font-normal">{formatEuroCents(hold.totalCents)}</span>
                </div>
                {hold.pricing.vatCents !== undefined ? (
                  <p className="text-[11px] text-ink-muted">
                    Waarvan {formatEuroCents(hold.pricing.vatCents)} BTW.
                  </p>
                ) : null}
              </div>

              <div className="rounded-md border border-border bg-surface-elevated p-3 text-xs text-ink-muted">
                <p className="font-medium text-charcoal">{policy.title}</p>
                <p className="mt-1">{policy.summary}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
