import { ApiError } from "@privesauna/shared";
import {
  assertProviderAmount,
  centsToDecimalString,
  decimalStringToCents,
  type CreateProviderPaymentInput,
  type CreateProviderRefundInput,
  type PaymentProvider,
  type ProviderPayment,
  type ProviderPaymentStatus,
  type ProviderRefund,
  type ProviderRefundStatus,
} from "./provider";

export const MOLLIE_API_BASE_URL = "https://api.mollie.com/v2";
const REQUEST_TIMEOUT_MS = 10_000;

interface MolliePaymentResource {
  id: string;
  status: string;
  amount: { value: string; currency: string };
  method?: string | null;
  metadata?: Record<string, string> | null;
  expiresAt?: string | null;
  paidAt?: string | null;
  _links?: { checkout?: { href: string } };
}

interface MollieRefundResource {
  id: string;
  paymentId: string;
  status: string;
  amount: { value: string; currency: string };
}

const PAYMENT_STATUS_MAP: Record<string, ProviderPaymentStatus> = {
  open: "open",
  pending: "pending",
  authorized: "authorized",
  paid: "paid",
  failed: "failed",
  canceled: "canceled",
  expired: "expired",
};

const REFUND_STATUS_MAP: Record<string, ProviderRefundStatus> = {
  queued: "queued",
  pending: "pending",
  processing: "processing",
  refunded: "refunded",
  failed: "failed",
  canceled: "canceled",
};

export interface MollieProviderOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Mollie Payments API client. Every status used by the platform is re-read from
 * `GET /payments/{id}` rather than trusted from webhook bodies.
 */
export class MollieProvider implements PaymentProvider {
  public readonly provider = "mollie" as const;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MollieProviderOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? MOLLIE_API_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async createPayment(input: CreateProviderPaymentInput): Promise<ProviderPayment> {
    assertProviderAmount(input.amountCents);
    const body: Record<string, unknown> = {
      amount: { currency: "EUR", value: centsToDecimalString(input.amountCents) },
      description: input.description,
      redirectUrl: input.redirectUrl,
      locale: "nl_NL",
      metadata: input.metadata,
    };
    if (input.webhookUrl) {
      body.webhookUrl = input.webhookUrl;
    }
    const resource = await this.request<MolliePaymentResource>("POST", "/payments", {
      body,
      idempotencyKey: input.idempotencyKey,
    });
    return toProviderPayment(resource);
  }

  async getPayment(paymentId: string): Promise<ProviderPayment> {
    const resource = await this.request<MolliePaymentResource>(
      "GET",
      `/payments/${encodeURIComponent(paymentId)}`,
    );
    return toProviderPayment(resource);
  }

  async createRefund(input: CreateProviderRefundInput): Promise<ProviderRefund> {
    assertProviderAmount(input.amountCents);
    const resource = await this.request<MollieRefundResource>(
      "POST",
      `/payments/${encodeURIComponent(input.paymentId)}/refunds`,
      {
        body: {
          amount: { currency: "EUR", value: centsToDecimalString(input.amountCents) },
          description: input.description,
        },
        idempotencyKey: input.idempotencyKey,
      },
    );
    return toProviderRefund(resource);
  }

  async getRefund(paymentId: string, refundId: string): Promise<ProviderRefund> {
    const resource = await this.request<MollieRefundResource>(
      "GET",
      `/payments/${encodeURIComponent(paymentId)}/refunds/${encodeURIComponent(refundId)}`,
    );
    return toProviderRefund(resource);
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    options: { body?: unknown; idempotencyKey?: string } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (options.idempotencyKey) {
      headers["Idempotency-Key"] = options.idempotencyKey;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Betaalprovider is niet bereikbaar.");
    }

    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Betaalprovider gaf een fout terug.", {
        providerHttpStatus: response.status,
      });
    }
    if (!json || typeof json !== "object") {
      throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Ongeldig antwoord van betaalprovider.");
    }
    return json as T;
  }
}

function parseOptionalDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toProviderPayment(resource: MolliePaymentResource): ProviderPayment {
  if (
    !resource ||
    typeof resource.id !== "string" ||
    resource.id.length === 0 ||
    typeof resource.status !== "string" ||
    !resource.amount ||
    typeof resource.amount.value !== "string" ||
    typeof resource.amount.currency !== "string"
  ) {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Ongeldige betaalgegevens van provider.");
  }
  const status = PAYMENT_STATUS_MAP[resource.status];
  if (!status) {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Onbekende betaalstatus van provider.");
  }
  if (resource.amount.currency !== "EUR") {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Onverwachte valuta van provider.");
  }
  return {
    id: resource.id,
    status,
    amountCents: decimalStringToCents(resource.amount.value),
    currency: "EUR",
    method: resource.method ?? null,
    checkoutUrl: resource._links?.checkout?.href ?? null,
    expiresAt: parseOptionalDate(resource.expiresAt),
    paidAt: parseOptionalDate(resource.paidAt),
    metadata: resource.metadata ?? {},
  };
}

function toProviderRefund(resource: MollieRefundResource): ProviderRefund {
  if (
    !resource ||
    typeof resource.id !== "string" ||
    resource.id.length === 0 ||
    typeof resource.paymentId !== "string" ||
    resource.paymentId.length === 0 ||
    typeof resource.status !== "string" ||
    !resource.amount ||
    typeof resource.amount.value !== "string" ||
    typeof resource.amount.currency !== "string"
  ) {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Ongeldige terugbetalingsgegevens van provider.");
  }
  const status = REFUND_STATUS_MAP[resource.status];
  if (!status) {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Onbekende terugbetalingsstatus van provider.");
  }
  if (resource.amount.currency !== "EUR") {
    throw new ApiError(502, "PAYMENT_PROVIDER_ERROR", "Onverwachte valuta van provider.");
  }
  return {
    id: resource.id,
    paymentId: resource.paymentId,
    status,
    amountCents: decimalStringToCents(resource.amount.value),
  };
}
