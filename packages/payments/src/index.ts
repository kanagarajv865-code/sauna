import { ApiError, assertIntegerCents, type AppEnv } from "@privesauna/shared";

/**
 * Phase 2 Foundation Skeleton for @privesauna/payments.
 * Env-driven adapter boundary: local/sandbox uses StubPaymentAdapter;
 * Phase 5 wires Mollie Checkout, webhook pull-verification, refunds, and payouts.
 */
export interface CreateCheckoutInput {
  bookingId: string;
  amountCents: number;
  description: string;
  redirectUrl: string;
  idempotencyKey: string;
}

export interface CheckoutSessionResult {
  provider: "stub" | "mollie";
  externalPaymentId: string;
  checkoutUrl: string;
  status: "OPEN";
}

export interface PaymentProviderAdapter {
  readonly provider: "stub" | "mollie";
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSessionResult>;
}

export class StubPaymentAdapter implements PaymentProviderAdapter {
  public readonly provider = "stub" as const;

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSessionResult> {
    assertIntegerCents(input.amountCents, "amountCents");
    return {
      provider: "stub",
      externalPaymentId: `tr_stub_${input.bookingId}`,
      checkoutUrl: `${input.redirectUrl}?stubPayment=tr_stub_${input.bookingId}`,
      status: "OPEN",
    };
  }
}

export function createPaymentAdapter(
  env: Pick<AppEnv, "PAYMENTS_PROVIDER" | "MOLLIE_API_KEY">,
): PaymentProviderAdapter {
  if (env.PAYMENTS_PROVIDER === "stub") {
    return new StubPaymentAdapter();
  }
  if (!env.MOLLIE_API_KEY) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "MOLLIE_API_KEY is required when PAYMENTS_PROVIDER=mollie.",
    );
  }
  throw new ApiError(
    501,
    "NOT_IMPLEMENTED",
    "Mollie payment integration is scheduled for Phase 5.",
  );
}

/**
 * Object storage adapter contract (local filesystem vs Cloudflare R2 EU).
 */
export interface ObjectStorageAdapter {
  readonly provider: "local" | "r2";
  getPublicUrl(key: string): string;
}

export function createStorageAdapter(
  env: Pick<AppEnv, "STORAGE_PROVIDER" | "LOCAL_STORAGE_DIR" | "R2_PUBLIC_BASE_URL">,
): ObjectStorageAdapter {
  if (env.STORAGE_PROVIDER === "local") {
    return {
      provider: "local",
      getPublicUrl: (key: string) => `/api/v1/local-storage/${encodeURIComponent(key)}`,
    };
  }
  const baseUrl = env.R2_PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (!baseUrl) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "R2_PUBLIC_BASE_URL is required when STORAGE_PROVIDER=r2.",
    );
  }
  return {
    provider: "r2",
    getPublicUrl: (key: string) => `${baseUrl}/${key.replace(/^\//, "")}`,
  };
}
