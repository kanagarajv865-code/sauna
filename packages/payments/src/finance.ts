import {
  assertBookingTransition,
  confirmBooking,
  isPgUniqueViolation,
} from "@privesauna/booking-engine";
import {
  prisma,
  type PaymentStatus,
  type PaymentType,
  type Prisma,
  type PrismaClient,
  type RefundStatus,
} from "@privesauna/db";
import {
  ApiError,
  assertIntegerCents,
  roundHalfUp,
} from "@privesauna/shared";
import {
  computeBookingLedger,
  computeDepositCents,
  computeRefundSplit,
  resolveCommissionBps,
  type CommissionRuleInput,
} from "./ledger";
import { renderInvoicePdf } from "./invoice-pdf";
import type { ObjectStorageWriter } from "./storage";
import {
  assertProviderAmount,
  type PaymentProvider,
  type ProviderPaymentStatus,
  type ProviderRefund,
  type ProviderRefundStatus,
} from "./provider";
import { StubPaymentProvider } from "./stub-provider";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export interface FinanceContext {
  provider: PaymentProvider;
  storage: ObjectStorageWriter;
  client?: Db;
  now?: Date;
  issuerName?: string;
}

const DEFAULT_ISSUER_NAME = "EigenSauna";

const CANCELLED_STATUSES = ["CANCELLED_BY_CUSTOMER", "CANCELLED_BY_PARTNER", "CANCELLED_BY_ADMIN"];
const SETTLABLE_STATUSES = ["CONFIRMED", "COMPLETED", "NO_SHOW", ...CANCELLED_STATUSES];
const REFUND_TARGET_STATUSES = ["EXPIRED", ...CANCELLED_STATUSES];

const PAYMENT_STATUS_BY_PROVIDER: Record<ProviderPaymentStatus, PaymentStatus> = {
  open: "OPEN",
  pending: "PENDING",
  authorized: "PENDING",
  paid: "PAID",
  failed: "FAILED",
  canceled: "CANCELED",
  expired: "EXPIRED",
};

const PROVIDER_PAYMENT_STATUS_BY_LOCAL: Record<PaymentStatus, ProviderPaymentStatus> = {
  OPEN: "open",
  PENDING: "pending",
  PAID: "paid",
  FAILED: "failed",
  CANCELED: "canceled",
  EXPIRED: "expired",
};

const REFUND_STATUS_BY_PROVIDER: Record<ProviderRefundStatus, RefundStatus> = {
  queued: "PENDING",
  pending: "PENDING",
  processing: "PENDING",
  refunded: "REFUNDED",
  failed: "FAILED",
  canceled: "FAILED",
};

const PROVIDER_REFUND_STATUS_BY_LOCAL: Record<RefundStatus, ProviderRefundStatus> = {
  PENDING: "pending",
  REFUNDED: "refunded",
  FAILED: "failed",
};

function hydrateStubPaymentIfNeeded(
  provider: PaymentProvider,
  payment: {
    provider: string;
    externalPaymentId: string;
    bookingId: string;
    paymentType: PaymentType;
    status: PaymentStatus;
    amountCents: number;
    method: string | null;
    checkoutUrl: string | null;
    expiresAt: Date | null;
    paidAt: Date | null;
    idempotencyKey: string;
    refunds?: Array<{
      externalRefundId: string | null;
      status: RefundStatus;
      amountCents: number;
      idempotencyKey: string;
    }>;
  },
): void {
  if (!(provider instanceof StubPaymentProvider) || payment.provider !== "stub") {
    return;
  }
  provider.hydratePayment({
    id: payment.externalPaymentId,
    status: PROVIDER_PAYMENT_STATUS_BY_LOCAL[payment.status],
    amountCents: payment.amountCents,
    method: payment.method,
    checkoutUrl: payment.checkoutUrl,
    expiresAt: payment.expiresAt,
    paidAt: payment.paidAt,
    idempotencyKey: payment.idempotencyKey,
    metadata: { bookingId: payment.bookingId, paymentType: payment.paymentType },
    refunds: (payment.refunds ?? [])
      .filter((r): r is typeof r & { externalRefundId: string } => r.externalRefundId !== null)
      .map((r) => ({
        id: r.externalRefundId,
        status: PROVIDER_REFUND_STATUS_BY_LOCAL[r.status],
        amountCents: r.amountCents,
        idempotencyKey: r.idempotencyKey,
      })),
  });
}

export interface CheckoutResult {
  paymentId: string;
  externalPaymentId: string;
  paymentType: PaymentType;
  amountCents: number;
  checkoutUrl: string | null;
  reused: boolean;
}

export interface CreateBookingCheckoutInput extends FinanceContext {
  bookingId: string;
  idempotencyKey: string;
  redirectUrl: string;
  webhookUrl: string | null;
}

export async function createBookingCheckout(input: CreateBookingCheckoutInput): Promise<CheckoutResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const booking = await client.booking.findUnique({
    where: { id: input.bookingId },
    include: { suite: { include: { location: true } }, hold: true, payments: true },
  });
  if (!booking) {
    throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
  }
  if (booking.status !== "PENDING_PAYMENT" && booking.status !== "CONFIRMED") {
    throw new ApiError(409, "CONFLICT", "Deze boeking kan nu niet worden betaald.", {
      status: booking.status,
    });
  }
  if (
    booking.status === "PENDING_PAYMENT" &&
    booking.hold &&
    (booking.hold.status !== "ACTIVE" || booking.hold.expiresAtUtc.getTime() <= now.getTime())
  ) {
    throw new ApiError(
      410,
      "HOLD_EXPIRED",
      "Je tijdelijke reservering is verlopen. Kies opnieuw een tijdslot.",
    );
  }

  const scopedKey = `${booking.id}:${input.idempotencyKey}`;
  const sameRequest = booking.payments.find((payment) => payment.idempotencyKey === scopedKey);
  if (sameRequest) {
    if (sameRequest.provider !== input.provider.provider) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Betaalprovider komt niet overeen met de oorspronkelijke betaling.",
      );
    }
    return toCheckoutResult(sameRequest, true);
  }

  const openPayment = booking.payments.find(
    (payment) =>
      payment.provider === input.provider.provider &&
      (payment.status === "OPEN" || payment.status === "PENDING") &&
      (!payment.expiresAt || payment.expiresAt.getTime() > now.getTime()),
  );
  if (openPayment) {
    return toCheckoutResult(openPayment, true);
  }

  const grossPaidCents = booking.payments
    .filter((payment) => payment.status === "PAID")
    .reduce((sum, payment) => sum + payment.amountCents, 0);
  const effectivePaidCents = Math.max(booking.amountPaidCents, grossPaidCents);
  const remainingCents = booking.totalCents - effectivePaidCents;
  if (remainingCents <= 0) {
    throw new ApiError(409, "CONFLICT", "Deze boeking is al volledig betaald.");
  }

  const depositDueCents =
    booking.depositDueCents > 0
      ? booking.depositDueCents
      : computeDepositCents(booking.totalCents, booking.suite.location.depositBps);

  let paymentType: PaymentType;
  let amountCents: number;
  if (booking.status === "CONFIRMED" || effectivePaidCents > 0) {
    paymentType = "BALANCE";
    amountCents = remainingCents;
  } else if (depositDueCents > 0 && depositDueCents < booking.totalCents) {
    paymentType = "DEPOSIT";
    amountCents = depositDueCents;
  } else {
    paymentType = "FULL";
    amountCents = booking.totalCents;
  }
  assertProviderAmount(amountCents);

  const remote = await input.provider.createPayment({
    amountCents,
    description: `EigenSauna boeking ${booking.bookingNumber}`,
    redirectUrl: input.redirectUrl,
    webhookUrl: input.webhookUrl,
    idempotencyKey: scopedKey,
    metadata: { bookingId: booking.id, paymentType },
  });

  try {
    const payment = await client.$transaction(async (tx) => {
      if (booking.depositDueCents !== depositDueCents) {
        await tx.booking.update({
          where: { id: booking.id },
          data: { depositDueCents, updatedAt: now },
        });
      }
      return tx.payment.create({
        data: {
          bookingId: booking.id,
          provider: input.provider.provider,
          externalPaymentId: remote.id,
          paymentType,
          status: PAYMENT_STATUS_BY_PROVIDER[remote.status],
          amountCents,
          currency: "EUR",
          idempotencyKey: scopedKey,
          checkoutUrl: remote.checkoutUrl,
          expiresAt: remote.expiresAt,
          createdAt: now,
          updatedAt: now,
        },
      });
    });
    return toCheckoutResult(payment, false);
  } catch (error) {
    if (!isPgUniqueViolation(error)) throw error;
    const existing = await client.payment.findFirst({
      where: { OR: [{ idempotencyKey: scopedKey }, { externalPaymentId: remote.id }] },
    });
    if (!existing) throw error;
    return toCheckoutResult(existing, true);
  }
}

function toCheckoutResult(
  payment: {
    id: string;
    externalPaymentId: string;
    paymentType: PaymentType;
    amountCents: number;
    checkoutUrl: string | null;
  },
  reused: boolean,
): CheckoutResult {
  return {
    paymentId: payment.id,
    externalPaymentId: payment.externalPaymentId,
    paymentType: payment.paymentType,
    amountCents: payment.amountCents,
    checkoutUrl: payment.checkoutUrl,
    reused,
  };
}

export type ReconcileOutcome =
  | "UNKNOWN_PAYMENT"
  | "METADATA_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "UNCHANGED"
  | "PAYMENT_UPDATED"
  | "BOOKING_CONFIRMED"
  | "LATE_PAYMENT_REACQUIRED"
  | "AUTO_REFUNDED";

export interface ReconcileResult {
  outcome: ReconcileOutcome;
  paymentStatus: PaymentStatus | null;
  bookingStatus: string | null;
  refundedCents: number;
}

/**
 * Webhook entry point. The webhook body only carries a payment id; the status is always
 * re-read from the provider API before any local state changes. Safe to replay.
 */
export async function reconcileProviderPayment(
  input: FinanceContext & { externalPaymentId: string },
): Promise<ReconcileResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const event = await client.paymentWebhookEvent.create({
    data: {
      provider: input.provider.provider,
      externalId: input.externalPaymentId,
      receivedAt: now,
    },
  });

  const finish = async (result: ReconcileResult, observedStatus: string | null) => {
    await client.paymentWebhookEvent.update({
      where: { id: event.id },
      data: { outcome: result.outcome, observedStatus, processedAt: new Date() },
    });
    return result;
  };

  const local = await client.payment.findUnique({
    where: { externalPaymentId: input.externalPaymentId },
    include: { refunds: true },
  });
  if (!local || local.provider !== input.provider.provider) {
    return finish(
      { outcome: "UNKNOWN_PAYMENT", paymentStatus: local?.status ?? null, bookingStatus: null, refundedCents: 0 },
      null,
    );
  }

  hydrateStubPaymentIfNeeded(input.provider, local);

  const remote = await input.provider.getPayment(input.externalPaymentId);
  const nextStatus = PAYMENT_STATUS_BY_PROVIDER[remote.status];

  if (remote.metadata.bookingId && remote.metadata.bookingId !== local.bookingId) {
    return finish(
      { outcome: "METADATA_MISMATCH", paymentStatus: local.status, bookingStatus: null, refundedCents: 0 },
      remote.status,
    );
  }
  if (nextStatus === "PAID" && remote.amountCents !== local.amountCents) {
    return finish(
      { outcome: "AMOUNT_MISMATCH", paymentStatus: local.status, bookingStatus: null, refundedCents: 0 },
      remote.status,
    );
  }

  let changed = false;
  if (local.status !== "PAID" && local.status !== nextStatus) {
    await client.$transaction(async (tx) => {
      if (nextStatus === "PAID") {
        const claimed = await tx.payment.updateMany({
          where: { id: local.id, status: { not: "PAID" } },
          data: { status: "PAID", paidAt: remote.paidAt ?? now, method: remote.method, updatedAt: now },
        });
        if (claimed.count === 1) {
          changed = true;
          await tx.booking.update({
            where: { id: local.bookingId },
            data: { amountPaidCents: { increment: local.amountCents }, updatedAt: now },
          });
        }
      } else {
        await tx.payment.update({
          where: { id: local.id },
          data: { status: nextStatus, updatedAt: now },
        });
        changed = true;
      }
    });
  }

  if (nextStatus !== "PAID" && local.status !== "PAID") {
    return finish(
      {
        outcome: changed ? "PAYMENT_UPDATED" : "UNCHANGED",
        paymentStatus: nextStatus,
        bookingStatus: null,
        refundedCents: 0,
      },
      remote.status,
    );
  }

  const settled = await settlePaidBooking({
    ...input,
    client,
    now,
    bookingId: local.bookingId,
    paymentId: local.id,
  });
  const outcome: ReconcileOutcome =
    settled.outcome === "UNCHANGED" && changed ? "PAYMENT_UPDATED" : settled.outcome;
  return finish({ ...settled, outcome, paymentStatus: PAYMENT_STATUS_BY_PROVIDER[remote.status] }, remote.status);
}

/**
 * Brings a booking in line with a paid payment: confirms it, or auto-refunds when the slot
 * can no longer be held or the booking is already cancelled. Safe to run more than once.
 */
async function settlePaidBooking(
  input: FinanceContext & { client: Db; now: Date; bookingId: string; paymentId: string },
): Promise<ReconcileResult> {
  const { client, now, bookingId, paymentId } = input;
  const booking = await client.booking.findUniqueOrThrow({ where: { id: bookingId } });

  if (booking.status === "PENDING_PAYMENT" || booking.status === "EXPIRED") {
    let confirmation: Awaited<ReturnType<typeof confirmBooking>> | null = null;
    try {
      confirmation = await confirmBooking({ bookingId, reason: "PAYMENT_CONFIRMED", now, client });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "INVALID_STATE_TRANSITION") throw error;
    }

    if (!confirmation || confirmation.outcome === "CONFLICT_REQUIRES_REFUND") {
      const refund = await refundBookingPayment({
        ...input,
        client,
        bookingId,
        reason: confirmation ? "LATE_PAYMENT_SLOT_CONFLICT" : "PAYMENT_FOR_UNAVAILABLE_BOOKING",
        idempotencyKey: `auto:${paymentId}`,
        initiatedByUserId: null,
      });
      return {
        outcome: "AUTO_REFUNDED",
        paymentStatus: null,
        bookingStatus: refund.bookingStatus,
        refundedCents: refund.refundedCents,
      };
    }

    await client.$transaction((tx) => ensureSettlement(tx, bookingId, now));
    await ensureInvoicePdfs({ client, storage: input.storage, bookingId });
    const after = await client.booking.findUniqueOrThrow({ where: { id: bookingId } });
    return {
      outcome:
        confirmation.outcome === "CONFIRMED_LATE_REACQUIRED"
          ? "LATE_PAYMENT_REACQUIRED"
          : "BOOKING_CONFIRMED",
      paymentStatus: null,
      bookingStatus: after.status,
      refundedCents: 0,
    };
  }

  if ((CANCELLED_STATUSES.includes(booking.status) || booking.status === "REFUNDED") && booking.amountPaidCents > 0) {
    const refund = await refundBookingPayment({
      ...input,
      client,
      bookingId,
      reason: "PAYMENT_AFTER_CANCELLATION",
      idempotencyKey: `auto:${paymentId}`,
      initiatedByUserId: null,
    });
    return {
      outcome: "AUTO_REFUNDED",
      paymentStatus: null,
      bookingStatus: refund.bookingStatus,
      refundedCents: refund.refundedCents,
    };
  }

  await client.$transaction((tx) => ensureSettlement(tx, bookingId, now));
  await ensureInvoicePdfs({ client, storage: input.storage, bookingId });
  return {
    outcome: "UNCHANGED",
    paymentStatus: null,
    bookingStatus: booking.status,
    refundedCents: 0,
  };
}

/**
 * Writes the immutable commission snapshot on the booking, then the single BOOKING_NET
 * payout line once the booking is fully paid. Both steps are no-ops when already applied.
 */
async function ensureSettlement(tx: Tx, bookingId: string, now: Date): Promise<void> {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    include: { suite: { include: { location: { include: { partnerOrg: true } } } } },
  });
  if (!SETTLABLE_STATUSES.includes(booking.status) || booking.amountPaidCents === 0) {
    return;
  }

  let snapshot = {
    commissionRateBps: booking.commissionRateBps,
    commissionCents: booking.commissionCents,
    partnerNetCents: booking.partnerNetCents,
  };
  if (booking.partnerNetCents === 0) {
    const rules: CommissionRuleInput[] = (await tx.commissionRule.findMany()).map((rule) => ({
      scope: rule.scope,
      partnerOrgId: rule.partnerOrgId,
      locationId: rule.locationId,
      commissionBps: rule.commissionBps,
      effectiveFrom: rule.effectiveFrom,
      effectiveTo: rule.effectiveTo,
    }));
    const commissionRateBps = resolveCommissionBps({
      rules,
      partnerOrgId: booking.partnerOrgId,
      locationId: booking.locationId,
      partnerOverrideBps: booking.suite.location.partnerOrg.commissionOverrideBps,
      at: booking.createdAt,
    });
    snapshot = computeBookingLedger({
      subtotalCents: booking.subtotalCents,
      vatCents: booking.vatCents,
      totalCents: booking.totalCents,
      commissionRateBps,
    });
    await tx.booking.update({
      where: { id: bookingId },
      data: { ...snapshot, updatedAt: now },
    });
  }

  if (booking.amountPaidCents < booking.totalCents) {
    return;
  }

  const existingNetLine = await tx.payoutLineItem.findFirst({
    where: { bookingId, lineType: "BOOKING_NET" },
    select: { id: true },
  });
  if (existingNetLine) {
    return;
  }

  await tx.payoutLineItem.create({
    data: {
      partnerOrgId: booking.partnerOrgId,
      bookingId,
      lineType: "BOOKING_NET",
      grossCents: booking.subtotalCents,
      commissionCents: snapshot.commissionCents,
      refundCents: 0,
      netCents: booking.subtotalCents - snapshot.commissionCents,
      eligibleAt: booking.guestEndUtc,
      createdAt: now,
    },
  });

  const existingInvoice = await tx.invoice.findFirst({
    where: { bookingId, invoiceType: "CUSTOMER_BOOKING" },
    select: { id: true },
  });
  if (!existingInvoice) {
    await issueInvoiceInTx(tx, {
      invoiceType: "CUSTOMER_BOOKING",
      bookingId,
      refundId: null,
      partnerOrgId: null,
      subtotalCents: booking.subtotalCents,
      vatCents: booking.vatCents,
      totalCents: booking.totalCents,
      now,
    });
  }
}

export interface RefundBookingInput extends FinanceContext {
  bookingId: string;
  amountCents?: number;
  reason: string;
  idempotencyKey: string;
  initiatedByUserId: string | null;
}

export interface RefundBookingResult {
  refundedCents: number;
  bookingStatus: string;
  refunds: Array<{ refundId: string; paymentId: string; amountCents: number; status: RefundStatus }>;
}

/**
 * Refunds up to the amount currently paid on a booking, split across its paid payments.
 * Each chunk is persisted before the provider call and reconciled once afterwards, so a
 * retry with the same idempotency key resumes instead of duplicating money movement.
 */
export async function refundBookingPayment(input: RefundBookingInput): Promise<RefundBookingResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const issuerName = input.issuerName ?? DEFAULT_ISSUER_NAME;

  const booking = await client.booking.findUnique({
    where: { id: input.bookingId },
    include: {
      payments: { where: { status: "PAID" }, orderBy: { createdAt: "asc" }, include: { refunds: true } },
    },
  });
  if (!booking) {
    throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
  }

  const keyPrefix = `${booking.id}:${input.idempotencyKey}:`;
  const existingForKey = await client.refund.findMany({
    where: { idempotencyKey: { startsWith: keyPrefix } },
    include: { payment: { include: { refunds: true } } },
    orderBy: { createdAt: "asc" },
  });

  const chunks: Array<{ paymentId: string; externalPaymentId: string; amountCents: number; idempotencyKey: string }> = [];
  if (existingForKey.length > 0) {
    const existingActiveTotal = existingForKey
      .filter((refund) => refund.status !== "FAILED")
      .reduce((sum, refund) => sum + refund.amountCents, 0);
    if (input.amountCents !== undefined) {
      assertIntegerCents(input.amountCents, "amountCents");
      if (input.amountCents <= 0) {
        throw new ApiError(400, "VALIDATION_ERROR", "Terugbetalingsbedrag is ongeldig.", {
          refundableCents: booking.amountPaidCents,
        });
      }
      if (existingActiveTotal > 0 && input.amountCents !== existingActiveTotal) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Idempotency-Key is al gebruikt voor een ander terugbetalingsbedrag.",
          { existingAmountCents: existingActiveTotal, requestedAmountCents: input.amountCents },
        );
      }
    }

    for (const existing of existingForKey) {
      if (existing.externalRefundId || existing.status === "FAILED") {
        continue;
      }
      if (existing.payment.provider !== input.provider.provider) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Betaalprovider komt niet overeen met de oorspronkelijke betaling.",
          { expectedProvider: existing.payment.provider, activeProvider: input.provider.provider },
        );
      }
      hydrateStubPaymentIfNeeded(input.provider, existing.payment);
      chunks.push({
        paymentId: existing.paymentId,
        externalPaymentId: existing.payment.externalPaymentId,
        amountCents: existing.amountCents,
        idempotencyKey: existing.idempotencyKey,
      });
    }
  } else {
    if (booking.amountPaidCents <= 0) {
      throw new ApiError(409, "CONFLICT", "Er is niets terug te betalen.", { refundableCents: 0 });
    }

    const requested = input.amountCents ?? booking.amountPaidCents;
    assertIntegerCents(requested, "amountCents");
    if (requested <= 0 || requested > booking.amountPaidCents) {
      throw new ApiError(400, "VALIDATION_ERROR", "Terugbetalingsbedrag is ongeldig.", {
        refundableCents: booking.amountPaidCents,
      });
    }

    const eligiblePayments = booking.payments.filter(
      (payment) => payment.provider === input.provider.provider,
    );
    if (booking.payments.length > 0 && eligiblePayments.length === 0) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Betaalprovider komt niet overeen met de oorspronkelijke betaling.",
        { expectedProvider: booking.payments[0]!.provider, activeProvider: input.provider.provider },
      );
    }

    let unallocated = requested;
    for (const payment of eligiblePayments) {
      if (unallocated === 0) break;
      const refundedOnPayment = payment.refunds
        .filter((refund) => refund.status !== "FAILED")
        .reduce((sum, refund) => sum + refund.amountCents, 0);
      const capacity = payment.amountCents - refundedOnPayment;
      if (capacity <= 0) continue;
      const amountCents = Math.min(capacity, unallocated);
      hydrateStubPaymentIfNeeded(input.provider, payment);
      chunks.push({
        paymentId: payment.id,
        externalPaymentId: payment.externalPaymentId,
        amountCents,
        idempotencyKey: `${keyPrefix}${payment.id}`,
      });
      unallocated -= amountCents;
    }
    if (unallocated > 0) {
      throw new ApiError(409, "CONFLICT", "Terugbetaling overschrijdt het betaalde bedrag.", {
        refundableCents: requested - unallocated,
      });
    }
  }

  for (const chunk of chunks) {
    const existing = await client.refund.findUnique({ where: { idempotencyKey: chunk.idempotencyKey } });
    if (existing?.externalRefundId || existing?.status === "FAILED") continue;

    let refundRow = existing;
    if (!refundRow) {
      try {
        refundRow = await client.refund.create({
          data: {
            paymentId: chunk.paymentId,
            bookingId: booking.id,
            amountCents: chunk.amountCents,
            reason: input.reason,
            status: "PENDING",
            initiatedByUserId: input.initiatedByUserId,
            idempotencyKey: chunk.idempotencyKey,
            createdAt: now,
            updatedAt: now,
          },
        });
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          const raced = await client.refund.findUnique({
            where: { idempotencyKey: chunk.idempotencyKey },
          });
          if (!raced || raced.externalRefundId || raced.status === "FAILED") {
            continue;
          }
          refundRow = raced;
        } else {
          throw error;
        }
      }
    }

    let remote: ProviderRefund;
    try {
      remote = await input.provider.createRefund({
        paymentId: chunk.externalPaymentId,
        amountCents: chunk.amountCents,
        description: `EigenSauna terugbetaling ${booking.bookingNumber}`,
        idempotencyKey: chunk.idempotencyKey,
      });
    } catch (error) {
      if (error instanceof ApiError && error.statusCode >= 400 && error.statusCode < 500) {
        await client.refund.updateMany({
          where: { id: refundRow.id, externalRefundId: null, status: "PENDING" },
          data: { status: "FAILED", updatedAt: now },
        });
      }
      throw error;
    }

    await client.$transaction(async (tx) => {
      const status = REFUND_STATUS_BY_PROVIDER[remote.status];
      const claimed = await tx.refund.updateMany({
        where: { id: refundRow.id, externalRefundId: null },
        data: {
          externalRefundId: remote.id,
          status,
          processedAt: status === "REFUNDED" ? now : null,
          updatedAt: now,
        },
      });
      if (claimed.count === 0 || status === "FAILED") {
        return;
      }
      await applyRefundLedger(tx, {
        bookingId: booking.id,
        refundId: refundRow.id,
        amountCents: chunk.amountCents,
        now,
      });
    });
  }

  const refundRows = await client.refund.findMany({
    where: { idempotencyKey: { startsWith: keyPrefix } },
    orderBy: { createdAt: "asc" },
  });

  let bookingAfter = await client.booking.findUniqueOrThrow({ where: { id: booking.id } });
  if (bookingAfter.amountPaidCents === 0 && REFUND_TARGET_STATUSES.includes(bookingAfter.status)) {
    await client.$transaction(async (tx) => {
      const current = await tx.booking.findUniqueOrThrow({ where: { id: booking.id } });
      if (current.status === "REFUNDED") return;
      assertBookingTransition(current.status, "REFUNDED");
      await tx.booking.update({ where: { id: booking.id }, data: { status: "REFUNDED", updatedAt: now } });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: current.status,
          toStatus: "REFUNDED",
          actorUserId: input.initiatedByUserId,
          reason: input.reason,
          createdAt: now,
        },
      });
    });
    bookingAfter = await client.booking.findUniqueOrThrow({ where: { id: booking.id } });
  }

  await ensureInvoicePdfs({ client, storage: input.storage, issuerName, bookingId: booking.id });

  return {
    refundedCents: refundRows
      .filter((refund) => refund.status !== "FAILED")
      .reduce((sum, refund) => sum + refund.amountCents, 0),
    bookingStatus: bookingAfter.status,
    refunds: refundRows.map((refund) => ({
      refundId: refund.id,
      paymentId: refund.paymentId,
      amountCents: refund.amountCents,
      status: refund.status,
    })),
  };
}

async function applyRefundLedger(
  tx: Tx,
  input: { bookingId: string; refundId: string; amountCents: number; now: Date },
): Promise<void> {
  const booking = await tx.booking.update({
    where: { id: input.bookingId },
    data: { amountPaidCents: { decrement: input.amountCents }, updatedAt: input.now },
  });

  const bookingNetLine = await tx.payoutLineItem.findFirst({
    where: { bookingId: booking.id, lineType: "BOOKING_NET" },
  });

  let split = computeRefundSplit({
    refundCents: input.amountCents,
    totalCents: booking.totalCents,
    vatCents: booking.vatCents,
    commissionRateBps: bookingNetLine ? booking.commissionRateBps : 0,
  });

  if (bookingNetLine) {
    if (booking.amountPaidCents === 0) {
      const priorAdjustments = await tx.payoutLineItem.findMany({
        where: { bookingId: booking.id, lineType: "REFUND_ADJUSTMENT" },
      });
      const priorRefundedTotal = priorAdjustments.reduce((sum, line) => sum + line.refundCents, 0);
      if (priorRefundedTotal + input.amountCents === booking.totalCents) {
        const residualSubtotal =
          bookingNetLine.grossCents +
          priorAdjustments.reduce((sum, line) => sum + line.grossCents, 0);
        const residualCommission =
          bookingNetLine.commissionCents +
          priorAdjustments.reduce((sum, line) => sum + line.commissionCents, 0);
        const residualPartnerShare = residualSubtotal - residualCommission;
        const residualVat = input.amountCents - residualSubtotal;
        if (
          residualSubtotal >= 0 &&
          residualVat >= 0 &&
          residualCommission >= 0 &&
          residualPartnerShare >= 0
        ) {
          split = {
            refundVatCents: residualVat,
            refundSubtotalCents: residualSubtotal,
            refundCommissionCents: residualCommission,
            partnerShareCents: residualPartnerShare,
          };
        }
      }
    }

    await tx.payoutLineItem.create({
      data: {
        partnerOrgId: booking.partnerOrgId,
        bookingId: booking.id,
        refundId: input.refundId,
        lineType: "REFUND_ADJUSTMENT",
        grossCents: -split.refundSubtotalCents,
        commissionCents: -split.refundCommissionCents,
        refundCents: input.amountCents,
        netCents: -split.partnerShareCents,
        eligibleAt: booking.guestEndUtc,
        createdAt: input.now,
      },
    });
  }

  await issueInvoiceInTx(tx, {
    invoiceType: "CREDIT_NOTE",
    bookingId: booking.id,
    refundId: input.refundId,
    partnerOrgId: null,
    subtotalCents: split.refundSubtotalCents,
    vatCents: split.refundVatCents,
    totalCents: input.amountCents,
    now: input.now,
  });
}

/**
 * Gapless numbering: the sequence row is incremented in the same transaction as the
 * invoice, so a rolled-back transaction never leaves a hole in `PS-YYYY-NNNNNN`.
 */
export async function nextInvoiceNumber(tx: Tx, year: number): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_number: number }>>`
    INSERT INTO "invoice_sequences" ("year", "last_number")
    VALUES (${year}, 1)
    ON CONFLICT ("year") DO UPDATE SET "last_number" = "invoice_sequences"."last_number" + 1
    RETURNING "last_number"
  `;
  const lastNumber = rows[0]?.last_number;
  if (lastNumber === undefined) {
    throw new ApiError(500, "INTERNAL_ERROR", "Factuurnummer kon niet worden gereserveerd.");
  }
  return `PS-${year}-${String(lastNumber).padStart(6, "0")}`;
}

async function issueInvoiceInTx(
  tx: Tx,
  input: {
    invoiceType: "CUSTOMER_BOOKING" | "CREDIT_NOTE";
    bookingId: string | null;
    refundId: string | null;
    partnerOrgId: string | null;
    subtotalCents: number;
    vatCents: number;
    totalCents: number;
    now: Date;
  },
) {
  assertIntegerCents(input.subtotalCents, "subtotalCents");
  assertIntegerCents(input.vatCents, "vatCents");
  assertIntegerCents(input.totalCents, "totalCents");
  if (input.subtotalCents + input.vatCents !== input.totalCents) {
    throw new ApiError(500, "INTERNAL_ERROR", "Factuurbedragen zijn niet in balans.");
  }
  const invoiceNumber = await nextInvoiceNumber(tx, input.now.getUTCFullYear());
  const vatRateBps =
    input.subtotalCents > 0 ? roundHalfUp((input.vatCents * 10_000) / input.subtotalCents) : 0;
  return tx.invoice.create({
    data: {
      invoiceNumber,
      invoiceType: input.invoiceType,
      bookingId: input.bookingId,
      refundId: input.refundId,
      partnerOrgId: input.partnerOrgId,
      subtotalCents: input.subtotalCents,
      vatCents: input.vatCents,
      totalCents: input.totalCents,
      vatBreakdownJson: [
        { rateBps: vatRateBps, baseCents: input.subtotalCents, vatCents: input.vatCents },
      ],
      issuedAt: input.now,
      createdAt: input.now,
    },
  });
}

/**
 * Renders and stores PDFs for invoices that do not have one yet. Rendering happens after
 * the ledger transaction commits, so a storage failure never rolls back money movement;
 * the next call picks up the missing PDF.
 */
export async function ensureInvoicePdfs(input: {
  client?: Db;
  storage: ObjectStorageWriter;
  issuerName?: string;
  bookingId?: string;
}): Promise<number> {
  const client = input.client ?? prisma;
  const invoices = await client.invoice.findMany({
    where: { pdfStorageKey: null, ...(input.bookingId ? { bookingId: input.bookingId } : {}) },
    orderBy: { createdAt: "asc" },
  });
  let rendered = 0;
  for (const invoice of invoices) {
    if (invoice.invoiceType === "CREDIT_NOTE" && invoice.refundId) {
      await ensureCreditNotePdf({
        client,
        storage: input.storage,
        refundId: invoice.refundId,
        issuerName: input.issuerName ?? DEFAULT_ISSUER_NAME,
      });
    } else if (invoice.invoiceType === "CUSTOMER_BOOKING" && invoice.bookingId) {
      await renderCustomerInvoice({
        client,
        storage: input.storage,
        invoiceId: invoice.id,
        bookingId: invoice.bookingId,
        issuerName: input.issuerName ?? DEFAULT_ISSUER_NAME,
      });
    } else {
      continue;
    }
    rendered += 1;
  }
  return rendered;
}

async function renderCustomerInvoice(input: {
  client: Db;
  storage: ObjectStorageWriter;
  invoiceId: string;
  bookingId: string;
  issuerName: string;
}): Promise<void> {
  const invoice = await input.client.invoice.findUniqueOrThrow({ where: { id: input.invoiceId } });
  const booking = await input.client.booking.findUniqueOrThrow({
    where: { id: input.bookingId },
    include: { suite: true },
  });
  const pdf = await renderInvoicePdf({
    documentType: "CUSTOMER_BOOKING",
    invoiceNumber: invoice.invoiceNumber,
    issuedAt: invoice.issuedAt,
    issuerName: input.issuerName,
    customerName: booking.customerName,
    customerEmail: booking.customerEmail,
    referenceLabel: "Boeking",
    referenceValue: booking.bookingNumber,
    lines: [
      {
        description: `Verblijf ${booking.suite.name} (${booking.durationMins} min, ${booking.guestCount} gasten)`,
        quantity: 1,
        subtotalCents: invoice.subtotalCents,
        vatRateBps: vatRateFromInvoice(invoice.subtotalCents, invoice.vatCents),
        vatCents: invoice.vatCents,
        totalCents: invoice.totalCents,
      },
    ],
    subtotalCents: invoice.subtotalCents,
    vatCents: invoice.vatCents,
    totalCents: invoice.totalCents,
  });
  const key = `invoices/${invoice.invoiceNumber}.pdf`;
  await input.storage.putObject(key, pdf, "application/pdf");
  await input.client.invoice.update({ where: { id: invoice.id }, data: { pdfStorageKey: key } });
}

async function ensureCreditNotePdf(input: {
  client: Db;
  storage: ObjectStorageWriter;
  refundId: string;
  issuerName: string;
}): Promise<void> {
  const invoice = await input.client.invoice.findUnique({ where: { refundId: input.refundId } });
  if (!invoice || invoice.pdfStorageKey) return;
  const refund = await input.client.refund.findUniqueOrThrow({ where: { id: input.refundId } });
  const booking = await input.client.booking.findUniqueOrThrow({
    where: { id: refund.bookingId },
    include: { suite: true },
  });
  const pdf = await renderInvoicePdf({
    documentType: "CREDIT_NOTE",
    invoiceNumber: invoice.invoiceNumber,
    issuedAt: invoice.issuedAt,
    issuerName: input.issuerName,
    customerName: booking.customerName,
    customerEmail: booking.customerEmail,
    referenceLabel: "Boeking",
    referenceValue: booking.bookingNumber,
    lines: [
      {
        description: `Terugbetaling ${booking.suite.name}`,
        quantity: 1,
        subtotalCents: invoice.subtotalCents,
        vatRateBps: vatRateFromInvoice(invoice.subtotalCents, invoice.vatCents),
        vatCents: invoice.vatCents,
        totalCents: invoice.totalCents,
      },
    ],
    subtotalCents: invoice.subtotalCents,
    vatCents: invoice.vatCents,
    totalCents: invoice.totalCents,
  });
  const key = `invoices/${invoice.invoiceNumber}.pdf`;
  await input.storage.putObject(key, pdf, "application/pdf");
  await input.client.invoice.update({ where: { id: invoice.id }, data: { pdfStorageKey: key } });
}

function vatRateFromInvoice(subtotalCents: number, vatCents: number): number {
  return subtotalCents > 0 ? roundHalfUp((vatCents * 10_000) / subtotalCents) : 0;
}

export async function refreshRefundStatus(
  input: FinanceContext & { refundId: string },
): Promise<{ status: RefundStatus }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  const refund = await client.refund.findUniqueOrThrow({
    where: { id: input.refundId },
    include: { payment: { include: { refunds: true } } },
  });
  if (!refund.externalRefundId || refund.status !== "PENDING") {
    return { status: refund.status };
  }
  if (refund.payment.provider !== input.provider.provider) {
    throw new ApiError(
      409,
      "CONFLICT",
      "Betaalprovider komt niet overeen met de oorspronkelijke betaling.",
      { expectedProvider: refund.payment.provider, activeProvider: input.provider.provider },
    );
  }
  hydrateStubPaymentIfNeeded(input.provider, refund.payment);
  const remote = await input.provider.getRefund(refund.payment.externalPaymentId, refund.externalRefundId);
  const status = REFUND_STATUS_BY_PROVIDER[remote.status];
  if (status !== refund.status) {
    if (status === "FAILED") {
      await client.$transaction(async (tx) => {
        const claimed = await tx.refund.updateMany({
          where: { id: refund.id, status: "PENDING" },
          data: { status: "FAILED", processedAt: null, updatedAt: now },
        });
        if (claimed.count === 0) {
          return;
        }
        await tx.booking.update({
          where: { id: refund.bookingId },
          data: { amountPaidCents: { increment: refund.amountCents }, updatedAt: now },
        });
        await tx.payoutLineItem.deleteMany({
          where: { refundId: refund.id, payoutId: null, lineType: "REFUND_ADJUSTMENT" },
        });
      });
    } else {
      await client.refund.update({
        where: { id: refund.id },
        data: { status, processedAt: status === "REFUNDED" ? now : null, updatedAt: now },
      });
    }
  }
  return { status };
}

export interface BuildPayoutsInput {
  periodStart: Date;
  periodEnd: Date;
  client?: Db;
  now?: Date;
}

export interface BuiltPayout {
  payoutId: string;
  partnerOrgId: string;
  lineCount: number;
  grossCents: number;
  commissionCents: number;
  refundCents: number;
  netCents: number;
}

/**
 * Attaches every eligible, unpaid ledger line to the partner's payout for the period.
 * Re-running for the same period only attaches newly eligible lines to DRAFT payouts.
 */
export async function buildPartnerPayouts(input: BuildPayoutsInput): Promise<BuiltPayout[]> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();
  if (input.periodEnd.getTime() <= input.periodStart.getTime()) {
    throw new ApiError(400, "VALIDATION_ERROR", "Periode-einde moet na periode-start liggen.");
  }

  return client.$transaction(async (tx) => {
    const eligible = await tx.payoutLineItem.findMany({
      where: { payoutId: null, eligibleAt: { lte: input.periodEnd } },
      orderBy: { createdAt: "asc" },
    });
    const byPartner = new Map<string, string[]>();
    for (const line of eligible) {
      const bucket = byPartner.get(line.partnerOrgId) ?? [];
      bucket.push(line.id);
      byPartner.set(line.partnerOrgId, bucket);
    }

    const results: BuiltPayout[] = [];
    for (const [partnerOrgId, lineIds] of byPartner) {
      const existing = await tx.partnerPayout.findUnique({
        where: {
          partnerOrgId_periodStart_periodEnd: {
            partnerOrgId,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
          },
        },
      });
      if (existing && existing.status !== "DRAFT") {
        continue;
      }

      const payout =
        existing ??
        (await tx.partnerPayout.create({
          data: {
            partnerOrgId,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            status: "DRAFT",
            grossCents: 0,
            commissionCents: 0,
            refundCents: 0,
            netCents: 0,
            createdAt: now,
            updatedAt: now,
          },
        }));

      await tx.payoutLineItem.updateMany({
        where: { id: { in: lineIds }, payoutId: null },
        data: { payoutId: payout.id },
      });

      const attached = await tx.payoutLineItem.findMany({ where: { payoutId: payout.id } });
      const totals = attached.reduce(
        (acc, line) => ({
          gross: acc.gross + line.grossCents,
          commission: acc.commission + line.commissionCents,
          refund: acc.refund + line.refundCents,
          net: acc.net + line.netCents,
        }),
        { gross: 0, commission: 0, refund: 0, net: 0 },
      );

      await tx.partnerPayout.update({
        where: { id: payout.id },
        data: {
          grossCents: totals.gross,
          commissionCents: totals.commission,
          refundCents: totals.refund,
          netCents: totals.net,
          updatedAt: now,
        },
      });

      results.push({
        payoutId: payout.id,
        partnerOrgId,
        lineCount: attached.length,
        grossCents: totals.gross,
        commissionCents: totals.commission,
        refundCents: totals.refund,
        netCents: totals.net,
      });
    }
    return results;
  });
}

export interface CreateCommissionRuleInput {
  client?: Db;
  now?: Date;
  scope: "GLOBAL" | "PARTNER" | "LOCATION";
  partnerOrgId: string | null;
  locationId: string | null;
  commissionBps: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByAdminId: string;
}

export async function createCommissionRule(input: CreateCommissionRuleInput) {
  const client = input.client ?? prisma;
  assertIntegerCents(input.commissionBps, "commissionBps");
  if (input.commissionBps < 0 || input.commissionBps > 5000) {
    throw new ApiError(400, "VALIDATION_ERROR", "Commissie moet tussen 0% en 50% liggen.");
  }
  if (input.scope === "PARTNER" && !input.partnerOrgId) {
    throw new ApiError(400, "VALIDATION_ERROR", "Partner-commissie vereist een partner.");
  }
  if (input.scope === "LOCATION" && !input.locationId) {
    throw new ApiError(400, "VALIDATION_ERROR", "Locatie-commissie vereist een locatie.");
  }
  return client.commissionRule.create({
    data: {
      scope: input.scope,
      partnerOrgId: input.scope === "PARTNER" ? input.partnerOrgId : null,
      locationId: input.scope === "LOCATION" ? input.locationId : null,
      commissionBps: input.commissionBps,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      createdByAdminId: input.createdByAdminId,
      createdAt: input.now ?? new Date(),
    },
  });
}

export interface ReconcileStalePaymentsInput extends FinanceContext {
  olderThan: Date;
  limit?: number;
}

/**
 * Safety net for missed provider webhooks: re-reads every payment still open or pending
 * since before `olderThan`. Per-payment failures are counted, not thrown, so one bad
 * provider response cannot block the rest of the batch.
 */
export async function reconcileStalePayments(
  input: ReconcileStalePaymentsInput,
): Promise<{ checked: number; failed: number }> {
  const client = input.client ?? prisma;
  const stale = await client.payment.findMany({
    where: {
      provider: input.provider.provider,
      status: { in: ["OPEN", "PENDING"] },
      createdAt: { lt: input.olderThan },
    },
    orderBy: { createdAt: "asc" },
    take: input.limit ?? 50,
    select: { externalPaymentId: true },
  });

  let failed = 0;
  for (const payment of stale) {
    try {
      await reconcileProviderPayment({
        provider: input.provider,
        storage: input.storage,
        client,
        ...(input.now ? { now: input.now } : {}),
        externalPaymentId: payment.externalPaymentId,
      });
    } catch {
      failed += 1;
    }
  }
  return { checked: stale.length, failed };
}
