export const SUPPORTED_CURRENCY = "EUR" as const;

export function assertIntegerCents(cents: number, label = "amountCents"): void {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`${label} must be a safe integer number of euro cents`);
  }
}

/**
 * Half-up rounding for integer cent calculations (VAT, platform commissions).
 */
export function roundHalfUp(value: number): number {
  if (value >= 0) {
    return Math.floor(value + 0.5);
  }
  return -Math.floor(-value + 0.5);
}

/**
 * Computes basis-points fee/tax in integer euro cents using half-up rounding.
 * Example: 1500 bps = 15.00%.
 */
export function calculateBpsCents(baseCents: number, bps: number): number {
  assertIntegerCents(baseCents, "baseCents");
  assertIntegerCents(bps, "bps");
  return roundHalfUp((baseCents * bps) / 10_000);
}

export function formatEuroCents(
  cents: number,
  locale: "nl-NL" | "en-NL" | "de-DE" = "nl-NL",
): string {
  assertIntegerCents(cents);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: SUPPORTED_CURRENCY,
  }).format(cents / 100);
}
