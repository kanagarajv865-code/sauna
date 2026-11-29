"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatEuroCents } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import {
  classifyApiError,
  isOfflineOrServerError,
  normalizeVoucherCodeInput,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import { ApiErrorState, VoucherNotFoundState } from "./states";

const PRESET_AMOUNTS = [5000, 10000, 15000, 20000];

export function GiftVoucherClient() {
  const locale = useLocale();
  const tLoading = useTranslations("states.loading");
  const purchaseSectionRef = useRef<HTMLDivElement | null>(null);
  const lookupInputRef = useRef<HTMLInputElement | null>(null);
  const [amountCents, setAmountCents] = useState(10000);
  const [purchaserName, setPurchaserName] = useState("");
  const [purchaserEmail, setPurchaserEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [purchaseErrorKind, setPurchaseErrorKind] = useState<StorefrontErrorKind | null>(null);
  const [issued, setIssued] = useState<{
    code: string;
    amountCents: number;
    recipientName: string;
    expiresAt: string;
  } | null>(null);

  const [lookupCode, setLookupCode] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<{
    code: string;
    status: string;
    remainingAmountCents: number;
    expiresAt: string;
  } | null>(null);
  const [lookupNotFoundCode, setLookupNotFoundCode] = useState<string | null>(null);
  const [lookupApiErrorKind, setLookupApiErrorKind] = useState<StorefrontErrorKind | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [newsletterDone, setNewsletterDone] = useState(false);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);

  const [referralName, setReferralName] = useState("");
  const [referralEmail, setReferralEmail] = useState("");
  const [referralLoading, setReferralLoading] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralNotice, setReferralNotice] = useState<string | null>(null);
  const [referralCodeResult, setReferralCodeResult] = useState<{
    code: string;
    rewardCents: number;
    friendRewardCents: number;
    referralCount: number;
  } | null>(null);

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
          recipientEmail,
          personalMessage: personalMessage || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        voucher?: {
          code: string;
          amountCents: number;
          recipientName: string;
          expiresAt: string;
        };
        data?: {
          voucher?: {
            code: string;
            amountCents: number;
            recipientName: string;
            expiresAt: string;
          };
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
    if (!normalized) return;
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
        voucher?: {
          code: string;
          status: string;
          remainingAmountCents: number;
          expiresAt: string;
        };
        data?: {
          voucher?: {
            code: string;
            status: string;
            remainingAmountCents: number;
            expiresAt: string;
          };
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
    setNewsletterError(null);
    try {
      const res = await fetch("/api/v1/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newsletterEmail, locale, source: "cadeaubon" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Aanmelden voor de nieuwsbrief is mislukt.");
      }
      setNewsletterDone(true);
      setNewsletterEmail("");
    } catch (err) {
      setNewsletterError(
        err instanceof Error ? err.message : "Aanmelden voor de nieuwsbrief is mislukt.",
      );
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
          ownerName: referralName,
          ownerEmail: referralEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Vriendencode aanmaken mislukt.");
      if (json?.code) {
        setReferralCodeResult({
          code: json.code,
          rewardCents: json.rewardCents,
          friendRewardCents: json.friendRewardCents,
          referralCount: json.referralCount,
        });
        return;
      }
      if (json?.accepted && typeof json?.message === "string") {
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

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:space-y-10 sm:px-6 sm:py-12">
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
              <div className="space-y-4 rounded-xl border border-sage/40 bg-sage/10 p-5 sm:p-6">
                <Badge tone="sage">Cadeaubon aangemaakt</Badge>
                <p className="break-all font-serif text-xl text-charcoal sm:text-2xl">
                  {issued.code}
                </p>
                <p className="text-sm text-charcoal">
                  Waarde: <strong>{formatEuroCents(issued.amountCents)}</strong> · Voor{" "}
                  <strong>{issued.recipientName}</strong> · Geldig t/m {issued.expiresAt.slice(0, 10)}
                </p>
                <Button variant="outline" size="sm" onClick={() => setIssued(null)}>
                  Nog een cadeaubon maken
                </Button>
              </div>
            ) : (
              <form onSubmit={handlePurchase} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ink-muted">Kies waarde</label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {PRESET_AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAmountCents(amt)}
                        className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                          amountCents === amt
                            ? "border-charcoal bg-charcoal text-canvas"
                            : "border-border bg-white text-charcoal hover:border-charcoal"
                        }`}
                      >
                        {formatEuroCents(amt)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-ink-muted">Jouw naam *</label>
                    <input
                      required
                      value={purchaserName}
                      onChange={(e) => setPurchaserName(e.target.value)}
                      className="mt-1 w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-ink-muted">Jouw e-mail *</label>
                    <input
                      required
                      type="email"
                      value={purchaserEmail}
                      onChange={(e) => setPurchaserEmail(e.target.value)}
                      className="mt-1 w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-ink-muted">Naam ontvanger *</label>
                    <input
                      required
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="mt-1 w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-ink-muted">E-mail ontvanger (optioneel)</label>
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className="mt-1 w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-muted">Persoonlijk bericht</label>
                  <textarea
                    rows={2}
                    value={personalMessage}
                    onChange={(e) => setPersonalMessage(e.target.value)}
                    placeholder="Geniet van een heerlijk ontspannen middag!"
                    className="mt-1 w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                  />
                </div>

                {error ? (
                  isOfflineOrServerError(purchaseErrorKind) ? (
                    <ApiErrorState kind={purchaseErrorKind ?? "server"} variant="inline" />
                  ) : (
                    <p role="alert" className="text-sm text-terracotta">
                      {error}
                    </p>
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
              <form onSubmit={handleLookup} className="flex gap-2">
                <input
                  ref={lookupInputRef}
                  required
                  placeholder="ES-CADEAU-XXXX-XXXX"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  className="type-numeric flex-1 rounded-lg border border-border bg-white px-3 py-2 font-mono text-sm uppercase"
                />
                <Button type="submit" variant="outline" size="sm" disabled={lookupLoading}>
                  {lookupLoading ? "..." : "Check"}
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
              {lookupResult && (
                <div className="rounded-lg border border-border bg-surface/60 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-charcoal">{lookupResult.code}</span>
                    <Badge tone={lookupResult.status === "ACTIVE" ? "sage" : "sand"}>
                      {lookupResult.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-charcoal">
                    Openstaand saldo: <strong>{formatEuroCents(lookupResult.remainingAmountCents)}</strong>
                  </p>
                  <p className="text-ink-muted">Geldig t/m {lookupResult.expiresAt.slice(0, 10)}</p>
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
                <div className="space-y-2 rounded-lg border border-sage/40 bg-sage/10 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-semibold text-charcoal">
                      {referralCodeResult.code}
                    </span>
                    <Badge tone="sage">{referralCodeResult.referralCount} uitgenodigd</Badge>
                  </div>
                  <p className="text-ink-muted">
                    Deel deze code met vrienden voor{" "}
                    <strong>{formatEuroCents(referralCodeResult.friendRewardCents)}</strong> korting
                    op hun eerste reservering bij EigenSauna.
                  </p>
                </div>
              ) : referralNotice ? (
                <div className="space-y-2 rounded-lg border border-sage/40 bg-sage/10 p-3 text-xs text-charcoal">
                  <p>{referralNotice}</p>
                </div>
              ) : (
                <form onSubmit={handleCreateReferral} className="space-y-2">
                  <input
                    required
                    placeholder="Jouw naam"
                    value={referralName}
                    onChange={(e) => setReferralName(e.target.value)}
                    className="w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                  />
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      required
                      type="email"
                      placeholder="naam@voorbeeld.nl"
                      value={referralEmail}
                      onChange={(e) => setReferralEmail(e.target.value)}
                      className="w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm sm:flex-1"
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
                  {referralError ? <p className="text-xs text-terracotta">{referralError}</p> : null}
                </form>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Nieuwe locaties & aanbiedingen</CardTitle>
              <CardDescription>
                Ontvang maximaal 1x per maand de nieuwste privé sauna suites in Nederland.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {newsletterDone ? (
                <p className="text-sm text-sage">Je bent aangemeld voor de EigenSauna nieuwsbrief!</p>
              ) : (
                <form onSubmit={handleNewsletter} className="space-y-2">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      required
                      type="email"
                      placeholder="naam@voorbeeld.nl"
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      className="w-full min-w-0 rounded-lg border border-border bg-white px-3 py-2 text-sm sm:flex-1"
                    />
                    <Button type="submit" size="sm" className="w-full shrink-0 sm:w-auto">
                      Aanmelden
                    </Button>
                  </div>
                  {newsletterError ? (
                    <p className="text-xs text-terracotta">{newsletterError}</p>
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
