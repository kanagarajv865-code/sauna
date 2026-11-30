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
  Input,
  Label,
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

const VOUCHER_STATUS_TONE: Record<string, "sage" | "sand" | "terracotta"> = {
  ACTIVE: "sage",
  REDEEMED: "sand",
  EXPIRED: "terracotta",
  CANCELLED: "terracotta",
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
  const t = useTranslations("voucher");
  const tLoading = useTranslations("states.loading");
  const locale = useLocale();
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

  function voucherStatusLabel(status: string): string {
    switch (status) {
      case "ACTIVE":
        return t("statusActive");
      case "REDEEMED":
        return t("statusRedeemed");
      case "EXPIRED":
        return t("statusExpired");
      case "CANCELLED":
        return t("statusCancelled");
      default:
        return status;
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
        data?: { voucher?: IssuedVoucher };
        error?: { message?: string };
      };
      if (!res.ok) {
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        setPurchaseErrorKind(kind);
        setError(json.error?.message ?? t("createError"));
        return;
      }
      const createdVoucher = json.voucher ?? json.data?.voucher ?? null;
      if (!createdVoucher) {
        setPurchaseErrorKind("server");
        setError(t("createError"));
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
      setError(err instanceof Error ? err.message : t("createError"));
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
        data?: { voucher?: LookupVoucher };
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
        setLookupError(json.error?.message ?? t("lookupError"));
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
        throw new Error(json?.error?.message ?? t("newsletterError"));
      }
      setNewsletterDone(true);
      setNewsletterEmail("");
    } catch (err) {
      setNewsletterError(err instanceof Error ? err.message : t("newsletterError"));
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
      const json = (await res.json().catch(() => null)) as {
        code?: string;
        rewardCents?: number;
        friendRewardCents?: number;
        referralCount?: number;
        accepted?: boolean;
        message?: string;
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        throw new Error(json?.error?.message ?? t("referralError"));
      }
      if (json?.code) {
        setReferralCodeResult({
          code: json.code,
          rewardCents: json.rewardCents ?? 1500,
          friendRewardCents: json.friendRewardCents ?? 1500,
          referralCount: json.referralCount ?? 0,
        });
        return;
      }
      if (json?.accepted && typeof json.message === "string") {
        setReferralNotice(json.message);
        return;
      }
      throw new Error(t("referralError"));
    } catch (err) {
      setReferralError(err instanceof Error ? err.message : t("referralError"));
    } finally {
      setReferralLoading(false);
    }
  }

  const lookupStatusTone = lookupResult
    ? (VOUCHER_STATUS_TONE[lookupResult.status] ?? ("sand" as const))
    : null;

  return (
    <div className="space-y-8 sm:space-y-10">
      <div className="max-w-2xl space-y-3">
        <Badge tone="bronze">{t("eyebrow")}</Badge>
        <h1 className="font-serif text-3xl text-charcoal sm:text-4xl">{t("title")}</h1>
        <p className="text-base text-ink-muted">{t("subtitle")}</p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
        <div ref={purchaseSectionRef} className="min-w-0">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>{t("composeTitle")}</CardTitle>
              <CardDescription>{t("composeSubtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              {issued ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="space-y-4 rounded-xl border border-sage/40 bg-sage-soft p-5 sm:p-6"
                >
                  <Badge tone="sage">{t("issuedBadge")}</Badge>
                  <p className="break-all font-mono text-xl font-semibold tracking-tight text-charcoal sm:text-2xl">
                    {issued.code}
                  </p>
                  <p className="text-sm text-charcoal">
                    {t("issuedSummary", {
                      amount: formatEuroCents(issued.amountCents),
                      recipient: issued.recipientName,
                      expires: issued.expiresAt.slice(0, 10),
                    })}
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
                      {t("createAnother")}
                    </Button>
                  </div>
                </div>
              ) : (
                <form
                  aria-label={t("composeTitle")}
                  onSubmit={handlePurchase}
                  className="space-y-4"
                >
                  <fieldset>
                    <legend
                      id="voucher-amount-legend"
                      className="block text-xs font-medium uppercase tracking-wider text-ink-muted"
                    >
                      {t("chooseAmount")}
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
                            className={`min-h-[44px] rounded-full border px-4 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 ${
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
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor="voucher-purchaser-name">{t("yourName")}</Label>
                      <Input
                        id="voucher-purchaser-name"
                        required
                        minLength={2}
                        autoComplete="name"
                        value={purchaserName}
                        onChange={(e) => setPurchaserName(e.target.value)}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor="voucher-purchaser-email">{t("yourEmail")}</Label>
                      <Input
                        id="voucher-purchaser-email"
                        required
                        type="email"
                        autoComplete="email"
                        value={purchaserEmail}
                        onChange={(e) => setPurchaserEmail(e.target.value)}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor="voucher-recipient-name">{t("recipientName")}</Label>
                      <Input
                        id="voucher-recipient-name"
                        required
                        minLength={2}
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor="voucher-recipient-email">{t("recipientEmail")}</Label>
                      <Input
                        id="voucher-recipient-email"
                        type="email"
                        value={recipientEmail}
                        onChange={(e) => setRecipientEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="voucher-personal-message">{t("personalMessage")}</Label>
                    <textarea
                      id="voucher-personal-message"
                      rows={2}
                      value={personalMessage}
                      onChange={(e) => setPersonalMessage(e.target.value)}
                      placeholder={t("personalMessagePlaceholder")}
                      className="w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-base text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:text-sm"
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
                    className="h-auto min-h-[48px] w-full whitespace-normal px-4 py-2.5 text-center leading-snug"
                  >
                    {submitting
                      ? t("creating")
                      : t("createButton", { amount: formatEuroCents(amountCents) })}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>{t("balanceTitle")}</CardTitle>
              <CardDescription>{t("balanceSubtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form
                aria-label={t("balanceTitle")}
                onSubmit={handleLookup}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <Label htmlFor="voucher-lookup-code" className="sr-only">
                  {t("codeLabel")}
                </Label>
                <Input
                  ref={lookupInputRef}
                  id="voucher-lookup-code"
                  required
                  placeholder={t("codePlaceholder")}
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  className="type-numeric w-full min-w-0 font-mono uppercase sm:flex-1"
                />
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={lookupLoading}
                  className="min-h-[44px] w-full shrink-0 sm:w-auto"
                >
                  {lookupLoading ? "…" : t("checkButton")}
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
              {lookupResult && lookupStatusTone && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-border bg-surface/60 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-charcoal">
                      {lookupResult.code}
                    </span>
                    <Badge tone={lookupStatusTone}>
                      {voucherStatusLabel(lookupResult.status)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-charcoal">
                    {t("remainingBalance")}{" "}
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
                    {lookupResult.status === "EXPIRED"
                      ? `Verlopen op ${lookupResult.expiresAt.slice(0, 10)}`
                      : t("validUntil", { date: lookupResult.expiresAt.slice(0, 10) })}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>{t("referralTitle")}</CardTitle>
              <CardDescription>{t("referralSubtitle")}</CardDescription>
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
                    <Badge tone="sage">
                      {t("referralInvited", { count: referralCodeResult.referralCount })}
                    </Badge>
                  </div>
                  <p className="text-charcoal-soft">
                    {t("referralShareHint", {
                      amount: formatEuroCents(referralCodeResult.friendRewardCents),
                    })}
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
                  aria-label={t("referralTitle")}
                  onSubmit={handleCreateReferral}
                  className="space-y-2"
                >
                  <div>
                    <Label htmlFor="referral-owner-name" className="sr-only">
                      {t("referralNameLabel")}
                    </Label>
                    <Input
                      id="referral-owner-name"
                      required
                      minLength={2}
                      autoComplete="name"
                      placeholder={t("referralNamePlaceholder")}
                      value={referralName}
                      onChange={(e) => setReferralName(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Label htmlFor="referral-owner-email" className="sr-only">
                      {t("referralEmailLabel")}
                    </Label>
                    <Input
                      id="referral-owner-email"
                      required
                      type="email"
                      autoComplete="email"
                      placeholder={t("referralEmailPlaceholder")}
                      value={referralEmail}
                      onChange={(e) => setReferralEmail(e.target.value)}
                      className="w-full min-w-0 sm:flex-1"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      className="min-h-[44px] w-full shrink-0 sm:w-auto"
                      disabled={referralLoading}
                    >
                      {referralLoading ? "…" : t("referralCreate")}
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
              <CardTitle>{t("newsletterTitle")}</CardTitle>
              <CardDescription>{t("newsletterSubtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {newsletterDone ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-sage/40 bg-sage-soft px-3.5 py-2.5 text-sm text-sage"
                >
                  {t("newsletterSuccess")}
                </div>
              ) : (
                <form
                  aria-label={t("newsletterTitle")}
                  onSubmit={handleNewsletter}
                  className="space-y-2"
                >
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Label htmlFor="voucher-newsletter-email" className="sr-only">
                      {t("newsletterEmailLabel")}
                    </Label>
                    <Input
                      id="voucher-newsletter-email"
                      required
                      type="email"
                      autoComplete="email"
                      placeholder={t("referralEmailPlaceholder")}
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      className="w-full min-w-0 sm:flex-1"
                    />
                    <Button
                      type="submit"
                      disabled={newsletterLoading}
                      className="min-h-[44px] w-full shrink-0 sm:w-auto"
                    >
                      {newsletterLoading ? "…" : t("newsletterCta")}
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
