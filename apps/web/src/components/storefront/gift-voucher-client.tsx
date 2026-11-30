"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatEuroCents } from "@privesauna/shared/money";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import { getNextRovingIndex } from "@/lib/a11y";
import {
  classifyApiError,
  isOfflineOrServerError,
  normalizeVoucherCodeInput,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import { ApiErrorState, VoucherNotFoundState } from "./states";

const PRESET_AMOUNTS = [5000, 10000, 15000, 20000];

const VOUCHER_STATUS_META: Record<
  string,
  { label: string; tone: "sage" | "sand" | "terracotta" }
> = {
  ACTIVE: { label: "Actief", tone: "sage" },
  REDEEMED: { label: "Verzilverd", tone: "sand" },
  EXPIRED: { label: "Verlopen", tone: "terracotta" },
  CANCELLED: { label: "Geannuleerd", tone: "terracotta" },
};

interface IssuedVoucher {
  code: string;
  amountCents: number;
  recipientName: string;
  expiresAt: string;
}

interface LookupVoucher {
  code: string;
  status: string;
  isExpired?: boolean;
  initialAmountCents?: number;
  remainingAmountCents: number;
  recipientName?: string;
  expiresAt: string;
}

interface ReferralResult {
  code: string;
  rewardCents: number;
  friendRewardCents: number;
  referralCount: number;
}
export function GiftVoucherClient() {
  const locale = useLocale();
  const tLoading = useTranslations("states.loading");
  const purchaseSectionRef = useRef<HTMLDivElement | null>(null);
  const lookupInputRef = useRef<HTMLInputElement | null>(null);
  const [amountCents, setAmountCents] = useState(10000);
  const amountRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [purchaserName, setPurchaserName] = useState("");
  const [purchaserEmail, setPurchaserEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [purchaseErrorKind, setPurchaseErrorKind] = useState<StorefrontErrorKind | null>(null);
  const [issued, setIssued] = useState<IssuedVoucher | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [lookupCode, setLookupCode] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<LookupVoucher | null>(null);
  const [lookupNotFoundCode, setLookupNotFoundCode] = useState<string | null>(null);
  const [lookupApiErrorKind, setLookupApiErrorKind] = useState<StorefrontErrorKind | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [newsletterLoading, setNewsletterLoading] = useState(false);
  const [newsletterDone, setNewsletterDone] = useState(false);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);

  const [referralName, setReferralName] = useState("");
  const [referralEmail, setReferralEmail] = useState("");
  const [referralLoading, setReferralLoading] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralNotice, setReferralNotice] = useState<string | null>(null);
  const [referralCodeResult, setReferralCodeResult] = useState<ReferralResult | null>(null);

  async function copyToClipboard(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 2500);
    } catch {
      setCopiedCode(null);
    }
  }

  async function handlePurchase(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setPurchaseErrorKind(null);
    try {
      const res = await fetch("/api/v1/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountCents,
          purchaserName,
          purchaserEmail,
          recipientName,
          recipientEmail: recipientEmail.trim() || undefined,
          personalMessage: personalMessage.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        voucher?: IssuedVoucher;
        data?: {
          voucher?: IssuedVoucher;
        };
        error?: { message?: string };
      };
      if (!res.ok) {
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        setPurchaseErrorKind(kind);
        setError(json.error?.message ?? "Cadeaubon aanmaken mislukt.");
        return;
      }
      const createdVoucher = json.voucher ?? json.data?.voucher ?? null;
      if (!createdVoucher) {
        setPurchaseErrorKind("server");
        setError("Onverwacht antwoord bij het aanmaken van de cadeaubon.");
        return;
      }
      setIssued(createdVoucher);
    } catch (err) {
      setPurchaseErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
      setError(err instanceof Error ? err.message : "Onbekende fout");
    } finally {
      setSubmitting(false);
    }
  }

  async function runVoucherLookup(codeInput: string) {
    const normalized = normalizeVoucherCodeInput(codeInput);
    if (!normalized) {
      setLookupError("Vul eerst een cadeauboncode in.");
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    setLookupNotFoundCode(null);
    setLookupApiErrorKind(null);
    setLookupResult(null);
    try {
      const res = await fetch(`/api/v1/vouchers?code=${encodeURIComponent(normalized)}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        voucher?: LookupVoucher;
        data?: {
          voucher?: LookupVoucher;
        };
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        if (kind === "not_found" || json.error?.code === "NOT_FOUND") {
          setLookupNotFoundCode(normalized);
          return;
        }
        if (isOfflineOrServerError(kind)) {
          setLookupApiErrorKind(kind);
          return;
        }
        setLookupError(json.error?.message ?? "Cadeaubon niet gevonden.");
        return;
      }
      const voucher = json.voucher ?? json.data?.voucher ?? null;
      if (!voucher) {
        setLookupNotFoundCode(normalized);
        return;
      }
      setLookupResult(voucher);
    } catch (err) {
      setLookupApiErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    await runVoucherLookup(lookupCode);
  }

  function handleTryAnotherVoucher() {
    setLookupNotFoundCode(null);
    setLookupError(null);
    setLookupApiErrorKind(null);
    setLookupCode("");
    window.setTimeout(() => lookupInputRef.current?.focus(), 0);
  }

  function handleJumpToPurchase() {
    purchaseSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function handleNewsletter(e: React.FormEvent) {
    e.preventDefault();
    setNewsletterLoading(true);
    setNewsletterError(null);
    const normalizedLocale = locale === "en" || locale === "de" ? locale : "nl";
    try {
      const res = await fetch("/api/v1/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newsletterEmail.trim(),
          locale: normalizedLocale,
          source: "cadeaubon",
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        subscribed?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Aanmelden voor de nieuwsbrief is mislukt.");
      }
      setNewsletterDone(true);
      setNewsletterEmail("");
    } catch (err) {
      setNewsletterError(
        err instanceof Error ? err.message : "Aanmelden voor de nieuwsbrief is mislukt.",
      );
    } finally {
      setNewsletterLoading(false);
    }
  }

  async function handleCreateReferral(e: React.FormEvent) {
    e.preventDefault();
    setReferralLoading(true);
    setReferralError(null);
    setReferralNotice(null);
    try {
      const res = await fetch("/api/v1/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerName: referralName.trim(),
          ownerEmail: referralEmail.trim(),
        }),
      });
      const json = (await res.json()) as {
        code?: string;
        accepted?: boolean;
        message?: string;
        rewardCents?: number;
        friendRewardCents?: number;
        referralCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json?.error?.message ?? "Vriendencode aanmaken mislukt.");
      if (json.code) {
        setReferralCodeResult({
          code: json.code,
          rewardCents: json.rewardCents ?? 1500,
          friendRewardCents: json.friendRewardCents ?? 1500,
          referralCount: json.referralCount ?? 0,
        });
        return;
      }
      if (json.accepted && typeof json.message === "string") {
        setReferralNotice(json.message);
        return;
      }
      throw new Error("Vriendencode kon niet worden opgehaald.");
    } catch (err) {
      setReferralError(err instanceof Error ? err.message : "Onbekende fout");
    } finally {
      setReferralLoading(false);
    }
  }

  const inputClassName =
    "mt-1 w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze";

  const lookupStatusMeta = lookupResult
    ? (VOUCHER_STATUS_META[lookupResult.status] ?? {
        label: lookupResult.status,
        tone: "sand" as const,
      })
    : null;

  return (
    <div className="space-y-8 sm:space-y-10">
      <div className="max-w-2xl space-y-3">
        <Badge tone="bronze">EigenSauna Cadeaubon</Badge>
        <h1 className="font-serif text-3xl text-charcoal sm:text-4xl">
          Geef totale ontspanning cadeau
        </h1>
        <p className="text-base text-ink-muted">
          De digitale EigenSauna cadeaubon is 2 jaar geldig bij alle aangesloten privé sauna locaties in Nederland. Direct verzilverd op live beschikbaarheid.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
        <div ref={purchaseSectionRef} className="min-w-0">
          <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Stel jouw cadeaubon samen</CardTitle>
            <CardDescription>
              Sandbox/lokale demo: cadeaubon wordt direct zonder echte betaling aangemaakt.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {issued ? (
              <div
                role="status"
                aria-live="polite"
                className="space-y-4 rounded-xl border border-sage/40 bg-sage-soft p-5 sm:p-6"
              >
                <Badge tone="sage">Cadeaubon aangemaakt</Badge>
                <p className="break-all font-mono text-xl font-semibold tracking-tight text-charcoal sm:text-2xl">
                  {issued.code}
                </p>
                <p className="text-sm text-charcoal">
                  Waarde: <strong>{formatEuroCents(issued.amountCents)}</strong> · Voor{" "}
                  <strong>{issued.recipientName}</strong> · Geldig t/m {issued.expiresAt.slice(0, 10)}
                </p>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <Button
                    type="button"
                    variant="charcoal"
                    size="sm"
                    onClick={() => void copyToClipboard(issued.code)}
                  >
                    {copiedCode === issued.code ? "Code gekopieerd" : "Kopieer code"}
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/zoeken">Bekijk privé sauna&apos;s</Link>
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setIssued(null)}>
                    Nog een cadeaubon maken
                  </Button>
                </div>
              </div>
            ) : (
              <form
                aria-label="Cadeaubon samenstellen"
                onSubmit={handlePurchase}
                className="space-y-4"
              >
                <fieldset>
                  <legend
                    id="voucher-amount-legend"
                    className="block text-xs font-medium uppercase tracking-wider text-ink-muted"
                  >
                    Kies waarde
                  </legend>
                  <div
                    role="radiogroup"
                    aria-labelledby="voucher-amount-legend"
                    className="mt-2 flex flex-wrap gap-2"
                  >
                    {PRESET_AMOUNTS.map((amt, index) => {
                      const active = amountCents === amt;
                      return (
                        <button
                          key={amt}
                          ref={(el) => {
                            amountRefs.current[index] = el;
                          }}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          tabIndex={active ? 0 : -1}
                          onClick={() => setAmountCents(amt)}
                          onKeyDown={(e) => {
                            const nextIdx = getNextRovingIndex(
                              e.key,
                              index,
                              PRESET_AMOUNTS.length,
                              "horizontal",
                            );
                            if (nextIdx === null) return;
                            e.preventDefault();
                            const nextAmt = PRESET_AMOUNTS[nextIdx];
                            if (nextAmt !== undefined) {
                              setAmountCents(nextAmt);
                              amountRefs.current[nextIdx]?.focus();
                            }
                          }}
                          className={`rounded-full border px-4 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 ${
                            active
                              ? "border-charcoal bg-charcoal text-canvas"
                              : "border-border-strong bg-surface-elevated text-charcoal hover:border-charcoal"
                          }`}
                        >
                          {formatEuroCents(amt)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="voucher-purchaser-name"
                      className="block text-xs font-medium text-ink-muted"
                    >
                      Jouw naam *
                    </label>
                    <input
                      id="voucher-purchaser-name"
                      required
                      minLength={2}
                      autoComplete="name"
                      value={purchaserName}
                      onChange={(e) => setPurchaserName(e.target.value)}
                      className={inputClassName}
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="voucher-purchaser-email"
                      className="block text-xs font-medium text-ink-muted"
                    >
                      Jouw e-mail *
                    </label>
                    <input
                      id="voucher-purchaser-email"
                      required
                      type="email"
                      autoComplete="email"
                      value={purchaserEmail}
                      onChange={(e) => setPurchaserEmail(e.target.value)}
                      className={inputClassName}
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="voucher-recipient-name"
                      className="block text-xs font-medium text-ink-muted"
                    >
                      Naam ontvanger *
                    </label>
                    <input
                      id="voucher-recipient-name"
                      required
                      minLength={2}
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className={inputClassName}
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="voucher-recipient-email"
                      className="block text-xs font-medium text-ink-muted"
                    >
                      E-mail ontvanger (optioneel)
                    </label>
                    <input
                      id="voucher-recipient-email"
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className={inputClassName}
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="voucher-personal-message"
                    className="block text-xs font-medium text-ink-muted"
                  >
                    Persoonlijk bericht
                  </label>
                  <textarea
                    id="voucher-personal-message"
                    rows={2}
                    value={personalMessage}
                    onChange={(e) => setPersonalMessage(e.target.value)}
                    placeholder="Geniet van een heerlijk ontspannen middag!"
                    className={inputClassName}
                  />
                </div>

                {error ? (
                  isOfflineOrServerError(purchaseErrorKind) ? (
                    <ApiErrorState kind={purchaseErrorKind ?? "server"} variant="inline" />
                  ) : (
                    <div
                      role="alert"
                      className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-3.5 py-2.5 text-sm text-terracotta"
                    >
                      {error}
                    </div>
                  )
                ) : null}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-auto min-h-11 w-full whitespace-normal px-4 py-2.5 text-center leading-snug"
                >
                  {submitting
                    ? "Aanmaken..."
                    : `Cadeaubon aanmaken (${formatEuroCents(amountCents)})`}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Saldo controleren</CardTitle>
              <CardDescription>Heb je al een EigenSauna cadeaubon ontvangen?</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form
                aria-label="Cadeaubonsaldo controleren"
                onSubmit={handleLookup}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <label htmlFor="voucher-lookup-code" className="sr-only">
                  Cadeauboncode
                </label>
                <input
                  ref={lookupInputRef}
                  id="voucher-lookup-code"
                  required
                  placeholder="ES-CADEAU-XXXX-XXXX"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  className="type-numeric min-w-0 flex-1 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 font-mono text-sm uppercase text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                />
                <Button type="submit" variant="outline" size="sm" disabled={lookupLoading}>
                  {lookupLoading ? "Checken..." : "Check"}
                </Button>
              </form>
              {lookupLoading ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="space-y-2 rounded-xl border border-border bg-surface/60 p-4"
                >
                  <span className="sr-only">{tLoading("voucherChecking")}</span>
                  <div className="h-3.5 w-36 rounded bg-surface-muted/80 motion-safe:animate-pulse" />
                  <div className="h-3 w-48 rounded bg-surface-muted/70 motion-safe:animate-pulse" />
                </div>
              ) : null}
              {lookupNotFoundCode ? (
                <VoucherNotFoundState
                  enteredCode={lookupNotFoundCode}
                  onTryAnother={handleTryAnotherVoucher}
                  onCreateNew={handleJumpToPurchase}
                />
              ) : null}
              {lookupApiErrorKind ? (
                <ApiErrorState
                  kind={lookupApiErrorKind}
                  variant="inline"
                  retrying={lookupLoading}
                  onRetry={() => void runVoucherLookup(lookupCode)}
                />
              ) : null}
              {lookupError ? (
                <p role="alert" className="text-xs text-terracotta">
                  {lookupError}
                </p>
              ) : null}
              {lookupResult && lookupStatusMeta && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-border bg-surface/60 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-charcoal">
                      {lookupResult.code}
                    </span>
                    <Badge tone={lookupStatusMeta.tone}>{lookupStatusMeta.label}</Badge>
                  </div>
                  <p className="mt-1 text-charcoal">
                    Openstaand saldo:{" "}
                    <strong>{formatEuroCents(lookupResult.remainingAmountCents)}</strong>
                    {lookupResult.initialAmountCents !== undefined &&
                    lookupResult.initialAmountCents !== lookupResult.remainingAmountCents ? (
                      <span className="text-ink-muted">
                        {" "}
                        (oorspronkelijk {formatEuroCents(lookupResult.initialAmountCents)})
                      </span>
                    ) : null}
                  </p>
                  <p className="text-ink-muted">
                    {lookupResult.status === "EXPIRED" ? "Verlopen op" : "Geldig t/m"}{" "}
                    {lookupResult.expiresAt.slice(0, 10)}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Vrienden uitnodigen (€15 / €15)</CardTitle>
              <CardDescription>
                Deel jouw persoonlijke vriendencode: je vriend krijgt €15 korting op de eerste
                boeking en jij ontvangt €15 tegoed na afloop van het bezoek.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {referralCodeResult ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="space-y-2.5 rounded-lg border border-sage/40 bg-sage-soft p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-semibold text-charcoal">
                      {referralCodeResult.code}
                    </span>
                    <Badge tone="sage">{referralCodeResult.referralCount} uitgenodigd</Badge>
                  </div>
                  <p className="text-charcoal-soft">
                    Deel deze code met vrienden voor{" "}
                    <strong>{formatEuroCents(referralCodeResult.friendRewardCents)}</strong> korting
                    bij het afrekenen van hun eerste boeking bij EigenSauna.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copyToClipboard(referralCodeResult.code)}
                  >
                    {copiedCode === referralCodeResult.code ? "Code gekopieerd" : "Kopieer vriendencode"}
                  </Button>
                </div>
              ) : referralNotice ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="space-y-2 rounded-lg border border-sage/40 bg-sage-soft p-3 text-xs text-charcoal"
                >
                  <p>{referralNotice}</p>
                </div>
              ) : (
                <form
                  aria-label="Vriendencode aanmaken"
                  onSubmit={handleCreateReferral}
                  className="space-y-2"
                >
                  <label htmlFor="referral-owner-name" className="sr-only">
                    Jouw naam voor vriendencode
                  </label>
                  <input
                    id="referral-owner-name"
                    required
                    minLength={2}
                    autoComplete="name"
                    placeholder="Jouw naam"
                    value={referralName}
                    onChange={(e) => setReferralName(e.target.value)}
                    className="w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                  />
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <label htmlFor="referral-owner-email" className="sr-only">
                      Jouw e-mailadres voor vriendencode
                    </label>
                    <input
                      id="referral-owner-email"
                      required
                      type="email"
                      autoComplete="email"
                      placeholder="naam@voorbeeld.nl"
                      value={referralEmail}
                      onChange={(e) => setReferralEmail(e.target.value)}
                      className="w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:flex-1"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={referralLoading}
                      className="w-full shrink-0 sm:w-auto"
                    >
                      {referralLoading ? "..." : "Maak code"}
                    </Button>
                  </div>
                  {referralError ? (
                    <p role="alert" className="text-xs text-terracotta">
                      {referralError}
                    </p>
                  ) : null}
                </form>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Nieuwe locaties &amp; aanbiedingen</CardTitle>
              <CardDescription>
                Ontvang maximaal 1x per maand de nieuwste privé sauna suites in Nederland.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {newsletterDone ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-sage/40 bg-sage-soft px-3.5 py-2.5 text-sm text-sage"
                >
                  Je bent aangemeld voor de EigenSauna nieuwsbrief!
                </div>
              ) : (
                <form
                  aria-label="Aanmelden voor de nieuwsbrief"
                  onSubmit={handleNewsletter}
                  className="space-y-2"
                >
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <label htmlFor="voucher-newsletter-email" className="sr-only">
                      E-mailadres voor de nieuwsbrief
                    </label>
                    <input
                      id="voucher-newsletter-email"
                      required
                      type="email"
                      autoComplete="email"
                      placeholder="naam@voorbeeld.nl"
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      className="w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:flex-1"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={newsletterLoading}
                      className="w-full shrink-0 sm:w-auto"
                    >
                      {newsletterLoading ? "Bezig..." : "Aanmelden"}
                    </Button>
                  </div>
                  {newsletterError ? (
                    <p role="alert" className="text-xs text-terracotta">
                      {newsletterError}
                    </p>
                  ) : null}
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
