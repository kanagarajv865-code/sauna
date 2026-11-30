import * as React from "react";
import { formatEuroCents } from "@privesauna/shared/money";
import { getCancellationTiers } from "@/lib/booking-funnel-helpers";

interface IconProps {
  className?: string;
}

export function ClockIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5V12l3 1.75" />
    </svg>
  );
}

export function CalendarIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path strokeLinecap="round" d="M8 3.25V6.5M16 3.25V6.5M3.5 9.75h17" />
    </svg>
  );
}

export function UsersIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <circle cx="9.25" cy="8.5" r="3.25" />
      <path strokeLinecap="round" d="M3.75 18.75a5.5 5.5 0 0 1 11 0" />
      <circle cx="16.5" cy="9.5" r="2.5" />
      <path strokeLinecap="round" d="M16.5 14.25a4.25 4.25 0 0 1 3.75 4.25" />
    </svg>
  );
}

export function ShieldCheckIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.25 5 6.25v5.5c0 4.55 3 8.15 7 9.25 4-1.1 7-4.7 7-9.25v-5.5l-7-3Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m9.25 12 1.9 1.9 3.6-3.8" />
    </svg>
  );
}

export function LockIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="2.25" />
      <path strokeLinecap="round" d="M8.25 10.5V7.75a3.75 3.75 0 1 1 7.5 0v2.75" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function CheckCircleIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 12.25 2.5 2.5 5-5.25" />
    </svg>
  );
}

export function MapPinIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 20.5s6.5-5.35 6.5-10.75a6.5 6.5 0 1 0-13 0C5.5 15.15 12 20.5 12 20.5Z" />
      <circle cx="12" cy="9.75" r="2.25" />
    </svg>
  );
}

export function ArrowRightIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-5.5-5.5L19 12l-5.5 5.5" />
    </svg>
  );
}

export function AlertCircleIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9.25" />
      <path strokeLinecap="round" d="M12 8v4.5M12 16h.01" />
    </svg>
  );
}

export function CreditCardIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="M3 10h18M7 14.5h3.5" strokeLinecap="round" />
    </svg>
  );
}

export function CopyIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
    </svg>
  );
}

export function PrinterIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M7 8.5V4.5h10v4M6.5 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1.5" />
      <rect x="7" y="13.5" width="10" height="6" rx="1" />
    </svg>
  );
}

export function DownloadIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v10.25m0 0-3.75-3.75M12 14.75l3.75-3.75M4.75 18.75h14.5" />
    </svg>
  );
}

export function PaymentMethodsStrip({ compact = false }: { compact?: boolean }) {
  const methods = ["iDEAL | Wero", "Bancontact", "Visa / Mastercard", "Apple Pay"];
  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="flex flex-wrap items-center gap-1.5">
        {methods.map((method) => (
          <span
            key={method}
            className="inline-flex items-center rounded-md border border-border-strong/80 bg-surface-elevated px-2 py-0.5 text-[11px] font-medium tracking-tight text-charcoal-soft"
          >
            {method}
          </span>
        ))}
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-ink-muted">
        <LockIcon className="h-3.5 w-3.5 shrink-0 text-sage" />
        <span>Veilig betalen via Mollie (SSL) · Geen verborgen boekingskosten</span>
      </p>
    </div>
  );
}

export function CancellationTimeline({
  policyType,
  customPolicy,
  compact = false,
}: {
  policyType: string;
  customPolicy?: {
    freeCancelHoursBefore?: number;
    partialCancelHoursBefore?: number;
    partialRefundPercent?: number;
  } | null;
  compact?: boolean;
}) {
  const tiers = getCancellationTiers(policyType, customPolicy);
  const barTone = {
    sage: "bg-sage",
    ochre: "bg-ochre",
    terracotta: "bg-terracotta/70",
  } as const;
  const textTone = {
    sage: "text-sage",
    ochre: "text-ochre",
    terracotta: "text-terracotta",
  } as const;

  return (
    <div className={compact ? "space-y-2" : "space-y-2.5"}>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface">
        {tiers.map((tier) => (
          <div
            key={tier.tier}
            className={`h-full flex-1 ${barTone[tier.tone]} first:rounded-l-full last:rounded-r-full`}
          />
        ))}
      </div>
      <div
        className={`grid gap-2 ${
          tiers.length === 2 ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-3"
        }`}
      >
        {tiers.map((tier) => (
          <div
            key={tier.tier}
            className={`rounded-lg border border-border bg-canvas/85 ${
              compact ? "p-2" : "p-2.5"
            }`}
          >
            <p className="text-[11px] font-medium text-charcoal">{tier.window}</p>
            <p className={`mt-0.5 text-[11px] font-semibold ${textTone[tier.tone]}`}>
              {tier.refund}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PriceBreakdownList({
  baseLabel,
  baseDurationPriceCents,
  extraGuestCount,
  extraGuestsCents,
  extrasLabel,
  extrasCents,
  discountCents,
  vatCents,
  totalCents,
  depositBps = 0,
}: {
  baseLabel?: string;
  baseDurationPriceCents?: number;
  extraGuestCount?: number;
  extraGuestsCents?: number;
  extrasLabel?: string;
  extrasCents?: number;
  discountCents?: number;
  vatCents?: number;
  totalCents: number;
  depositBps?: number;
}) {
  const depositDueCents =
    depositBps > 0 ? Math.round((totalCents * depositBps) / 10_000) : 0;
  const remainderAtVenueCents = Math.max(0, totalCents - depositDueCents);

  return (
    <div className="type-numeric space-y-2 text-xs">
      {baseDurationPriceCents !== undefined ? (
        <div className="flex justify-between gap-4 text-charcoal-soft">
          <span>{baseLabel ?? "Basisprijs"}</span>
          <span className="tabular-nums font-medium text-charcoal">
            {formatEuroCents(baseDurationPriceCents)}
          </span>
        </div>
      ) : null}
      {extraGuestsCents && extraGuestsCents > 0 ? (
        <div className="flex justify-between gap-4 text-charcoal-soft">
          <span>
            Extra gasten{extraGuestCount ? ` (${extraGuestCount}×)` : ""}
          </span>
          <span className="tabular-nums font-medium text-charcoal">
            {formatEuroCents(extraGuestsCents)}
          </span>
        </div>
      ) : null}
      {extrasCents && extrasCents > 0 ? (
        <div className="flex justify-between gap-4 text-charcoal-soft">
          <span>{extrasLabel ?? "Extra's"}</span>
          <span className="tabular-nums font-medium text-charcoal">
            {formatEuroCents(extrasCents)}
          </span>
        </div>
      ) : null}
      {discountCents && discountCents > 0 ? (
        <div className="flex justify-between gap-4 text-sage">
          <span>Korting</span>
          <span className="tabular-nums font-medium">
            −{formatEuroCents(discountCents)}
          </span>
        </div>
      ) : null}

      <div className="flex justify-between gap-4 text-charcoal-soft">
        <span>Reserverings- &amp; boekingskosten</span>
        <span className="font-medium text-sage">Gratis (€ 0,00)</span>
      </div>

      <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border-strong/75 pt-2.5 text-sm">
        <div className="min-w-0">
          <p className="font-semibold text-charcoal">Totaal (all-in)</p>
          {vatCents !== undefined ? (
            <p className="text-[11px] text-ink-muted">
              Inclusief {formatEuroCents(vatCents)} BTW (21%)
            </p>
          ) : null}
        </div>
        <span className="type-price shrink-0 text-2xl font-normal tabular-nums text-charcoal">
          {formatEuroCents(totalCents)}
        </span>
      </div>

      {depositDueCents > 0 ? (
        <div className="mt-1 rounded-lg border border-bronze/35 bg-bronze-soft/55 p-2.5 text-[11px] text-charcoal-soft">
          <div className="flex justify-between font-medium text-charcoal">
            <span>Nu online betalen ({(depositBps / 100).toFixed(0)}% aanbetaling)</span>
            <span className="tabular-nums">{formatEuroCents(depositDueCents)}</span>
          </div>
          <div className="mt-0.5 flex justify-between text-ink-muted">
            <span>Restant op locatie</span>
            <span className="tabular-nums">{formatEuroCents(remainderAtVenueCents)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
