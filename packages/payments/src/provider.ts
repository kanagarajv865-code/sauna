import { ApiError, assertIntegerCents, type AppEnv } from "@privesauna/shared";
import { MollieProvider } from "./mollie-provider";
import { StubPaymentProvider } from "./stub-provider";

export type ProviderPaymentStatus =
  | "open"
  | "pending"
  | "authorized"
  | "paid"
  | "failed"
  | "canceled"
  | "expired";

export type ProviderRefundStatus =
  | "queued"
  | "pending"
  | "processing"
  | "refunded"
  | "failed"
  | "canceled";

export interface ProviderPayment {
  id: string;
  status: ProviderPaymentStatus;
  amountCents: number;
  currency: "EUR";
  method: string | null;
  checkoutUrl: string | null;
  expiresAt: Date | null;
  paidAt: Date | null;
  metadata: Record<string, string>;
}

export interface CreateProviderPaymentInput {
  amountCents: number;
  description: string;
  redirectUrl: string;
  webhookUrl: string | null;
  idempotencyKey: string;
  metadata: Record<string, string>;
}

export interface ProviderRefund {
  id: string;
  paymentId: string;
  status: ProviderRefundStatus;
  amountCents: number;
}

export interface CreateProviderRefundInput {
  paymentId: string;
  amountCents: number;
  description: string;
  idempotencyKey: string;
}

export interface PaymentProvider {
  readonly provider: "stub" | "mollie";
  createPayment(input: CreateProviderPaymentInput): Promise<ProviderPayment>;
  getPayment(paymentId: string): Promise<ProviderPayment>;
  createRefund(input: CreateProviderRefundInput): Promise<ProviderRefund>;
  getRefund(paymentId: string, refundId: string): Promise<ProviderRefund>;
}

export function assertProviderAmount(amountCents: number): void {
  assertIntegerCents(amountCents, "amountCents");
  if (amountCents <= 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "Bedrag moet groter zijn dan nul.");
  }
}

export function centsToDecimalString(cents: number): string {
  assertIntegerCents(cents, "amountCents");
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${fraction}`;
}

export function decimalStringToCents(value: string): number {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Ongeldig bedragformaat van betaalprovider.");
  }
  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Bedrag van betaalprovider valt buiten bereik.");
  }
  if (cents === 0) {
    return 0;
  }
  return sign === "-" ? -cents : cents;
}

export function createPaymentProvider(
  env: Pick<AppEnv, "PAYMENTS_PROVIDER" | "MOLLIE_API_KEY"> & { DEMO_MODE?: boolean },
  options: { fetchImpl?: typeof fetch; baseUrl?: string } = {},
): PaymentProvider {
  if (env.DEMO_MODE || env.PAYMENTS_PROVIDER === "stub") {
    return sharedStubProvider;
  }
  if (!env.MOLLIE_API_KEY) {
    throw new ApiError(
      500,
      "PROVIDER_CONFIG_ERROR",
      "MOLLIE_API_KEY is verplicht wanneer PAYMENTS_PROVIDER=mollie.",
    );
  }
  return new MollieProvider({
    apiKey: env.MOLLIE_API_KEY,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
  });
}

const globalForStub = globalThis as unknown as {
  __eigensaunaStubProvider?: StubPaymentProvider;
};

/**
 * Stub state is process-local; attach to globalThis in all NODE_ENV modes so Next.js
 * route modules (including production builds running with DEMO_MODE=true) share one
 * instance and checkout creation + status pulls resolve the same payment ids.
 */
const sharedStubProvider =
  globalForStub.__eigensaunaStubProvider ?? new StubPaymentProvider();

globalForStub.__eigensaunaStubProvider = sharedStubProvider;

export function getSharedStubProvider(): StubPaymentProvider {
  return sharedStubProvider;
}
