import crypto from "node:crypto";
import { ApiError } from "@privesauna/shared";
import {
  assertProviderAmount,
  type CreateProviderPaymentInput,
  type CreateProviderRefundInput,
  type PaymentProvider,
  type ProviderPayment,
  type ProviderPaymentStatus,
  type ProviderRefund,
} from "./provider";

/**
 * Deterministic in-process Mollie stand-in for local dev and tests. Makes no network calls.
 * Status transitions are driven explicitly via `setPaymentStatus`, mirroring what a
 * customer completing Hosted Checkout would produce in Mollie.
 */
export class StubPaymentProvider implements PaymentProvider {
  public readonly provider = "stub" as const;

  private readonly payments = new Map<string, ProviderPayment>();
  private readonly paymentsByIdempotencyKey = new Map<string, string>();
  private readonly refunds = new Map<string, ProviderRefund>();
  private readonly refundsByIdempotencyKey = new Map<string, string>();
  private readonly hydratedRefundedCents = new Map<string, number>();

  hasPayment(paymentId: string): boolean {
    return this.payments.has(paymentId);
  }

  /**
   * Restores a persisted stub payment into memory if missing (e.g. seeded demo payments,
   * dev-server reloads, or cross-process worker sweeps) without overwriting live in-memory state.
   */
  hydratePayment(input: {
    id: string;
    status: ProviderPaymentStatus;
    amountCents: number;
    currency?: "EUR";
    method?: string | null;
    checkoutUrl?: string | null;
    expiresAt?: Date | null;
    paidAt?: Date | null;
    metadata?: Record<string, string>;
    refundedCents?: number;
  }): ProviderPayment {
    if (this.payments.has(input.id)) {
      return this.snapshot(input.id);
    }
    assertProviderAmount(input.amountCents);
    this.payments.set(input.id, {
      id: input.id,
      status: input.status,
      amountCents: input.amountCents,
      currency: input.currency ?? "EUR",
      method: input.method ?? null,
      checkoutUrl: input.checkoutUrl ?? null,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      paidAt: input.paidAt ? new Date(input.paidAt) : null,
      metadata: { ...(input.metadata ?? {}) },
    });
    if (input.refundedCents && input.refundedCents > 0) {
      this.hydratedRefundedCents.set(input.id, input.refundedCents);
    }
    return this.snapshot(input.id);
  }

  async createPayment(input: CreateProviderPaymentInput): Promise<ProviderPayment> {
    assertProviderAmount(input.amountCents);

    const existingId = this.paymentsByIdempotencyKey.get(input.idempotencyKey);
    if (existingId) {
      return this.snapshot(existingId);
    }

    const id = `tr_stub_${crypto.randomBytes(8).toString("hex")}`;
    const payment: ProviderPayment = {
      id,
      status: "open",
      amountCents: input.amountCents,
      currency: "EUR",
      method: null,
      checkoutUrl: `${input.redirectUrl}?stubPayment=${id}`,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      paidAt: null,
      metadata: { ...input.metadata },
    };
    this.payments.set(id, payment);
    this.paymentsByIdempotencyKey.set(input.idempotencyKey, id);
    return this.snapshot(id);
  }

  async getPayment(paymentId: string): Promise<ProviderPayment> {
    if (!this.payments.has(paymentId)) {
      throw new ApiError(404, "NOT_FOUND", "Betaling niet gevonden bij de betaalprovider.");
    }
    return this.snapshot(paymentId);
  }

  setPaymentStatus(
    paymentId: string,
    status: ProviderPaymentStatus,
    options: { method?: string; paidAt?: Date } = {},
  ): ProviderPayment {
    const payment = this.payments.get(paymentId);
    if (!payment) {
      throw new ApiError(404, "NOT_FOUND", "Betaling niet gevonden bij de betaalprovider.");
    }
    payment.status = status;
    if (status === "paid") {
      payment.paidAt = options.paidAt ?? new Date();
      payment.method = options.method ?? "ideal";
    }
    return this.snapshot(paymentId);
  }

  async createRefund(input: CreateProviderRefundInput): Promise<ProviderRefund> {
    assertProviderAmount(input.amountCents);
    const payment = this.payments.get(input.paymentId);
    if (!payment) {
      throw new ApiError(404, "NOT_FOUND", "Betaling niet gevonden bij de betaalprovider.");
    }
    if (payment.status !== "paid") {
      throw new ApiError(409, "CONFLICT", "Alleen betaalde betalingen kunnen worden terugbetaald.");
    }

    const existingId = this.refundsByIdempotencyKey.get(input.idempotencyKey);
    if (existingId) {
      return { ...this.refunds.get(existingId)! };
    }

    const refundedSoFar =
      (this.hydratedRefundedCents.get(input.paymentId) ?? 0) +
      [...this.refunds.values()]
        .filter((refund) => refund.paymentId === input.paymentId && refund.status === "refunded")
        .reduce((sum, refund) => sum + refund.amountCents, 0);
    if (refundedSoFar + input.amountCents > payment.amountCents) {
      throw new ApiError(409, "CONFLICT", "Terugbetaling overschrijdt het betaalde bedrag.", {
        refundableCents: payment.amountCents - refundedSoFar,
      });
    }

    const id = `re_stub_${crypto.randomBytes(8).toString("hex")}`;
    const refund: ProviderRefund = {
      id,
      paymentId: input.paymentId,
      status: "refunded",
      amountCents: input.amountCents,
    };
    this.refunds.set(id, refund);
    this.refundsByIdempotencyKey.set(input.idempotencyKey, id);
    return { ...refund };
  }

  async getRefund(paymentId: string, refundId: string): Promise<ProviderRefund> {
    const refund = this.refunds.get(refundId);
    if (!refund || refund.paymentId !== paymentId) {
      throw new ApiError(404, "NOT_FOUND", "Terugbetaling niet gevonden bij de betaalprovider.");
    }
    return { ...refund };
  }

  private snapshot(id: string): ProviderPayment {
    const payment = this.payments.get(id)!;
    return {
      ...payment,
      expiresAt: payment.expiresAt ? new Date(payment.expiresAt) : null,
      paidAt: payment.paidAt ? new Date(payment.paidAt) : null,
      metadata: { ...payment.metadata },
    };
  }
}
