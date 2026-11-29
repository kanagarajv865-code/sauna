import { describe, expect, it, vi } from "vitest";
import {
  applyDiscountToPricingSnapshot,
  calculateSuiteQuote,
  computePromoDiscount,
  computeVoucherRestorationCents,
  qualifyBookingDiscountInTx,
  resolveEffectiveVoucherStatus,
  reverseBookingDiscountInTx,
} from "@privesauna/booking-engine";
import type { Prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";

const sampleSuite = {
  minGuests: 1,
  maxGuests: 6,
  includedGuests: 2,
  basePriceCents: 12000,
  extraGuestPriceCents: 2500,
  minDurationMins: 120,
  maxDurationMins: 240,
};

const sampleOptions = [
  {
    durationMins: 120,
    priceCents: 12000,
    includedGuests: 2,
    extraGuestPriceCents: 2500,
    isActive: true,
  },
];

describe("Discount pricing, clamping & voucher status invariants", () => {
  it("clamps discountCents to grossCents in calculateSuiteQuote so totals stay internally consistent", () => {
    const quote = calculateSuiteQuote({
      suite: sampleSuite,
      durationOptions: sampleOptions,
      durationMins: 120,
      guestCount: 2,
      discountCents: 25000, // exceeds 12000 gross
    });

    expect(quote.totalCents).toBe(0);
    expect(quote.discountCents).toBe(12000);
    expect(quote.subtotalCents).toBe(0);
    expect(quote.vatCents).toBe(0);
  });

  it("rejects negative discountCents or extrasCents in calculateSuiteQuote", () => {
    expect(() =>
      calculateSuiteQuote({
        suite: sampleSuite,
        durationOptions: sampleOptions,
        durationMins: 120,
        guestCount: 2,
        discountCents: -500,
      }),
    ).toThrow(ApiError);

    expect(() =>
      calculateSuiteQuote({
        suite: sampleSuite,
        durationOptions: sampleOptions,
        durationMins: 120,
        guestCount: 2,
        extrasCents: -100,
      }),
    ).toThrow(ApiError);
  });

  it("applies discounts to an existing PricingSnapshot with accurate VAT recalculation", () => {
    const base = calculateSuiteQuote({
      suite: sampleSuite,
      durationOptions: sampleOptions,
      durationMins: 120,
      guestCount: 3, // 12000 + 2500 = 14500
    });
    expect(base.totalCents).toBe(14500);

    const partial = applyDiscountToPricingSnapshot(base, 4500);
    expect(partial.discountCents).toBe(4500);
    expect(partial.totalCents).toBe(10000);
    expect(partial.subtotalCents + partial.vatCents).toBe(10000);

    const full = applyDiscountToPricingSnapshot(base, 20000);
    expect(full.discountCents).toBe(14500);
    expect(full.totalCents).toBe(0);
    expect(full.subtotalCents).toBe(0);
    expect(full.vatCents).toBe(0);

    expect(() => applyDiscountToPricingSnapshot(base, -1)).toThrow(ApiError);
  });

  it("clamps PERCENT_BPS above 10000 and handles negative values in computePromoDiscount", () => {
    const over100 = computePromoDiscount({
      subtotalCents: 12000,
      discountType: "PERCENT_BPS",
      value: 50000, // 500% -> clamped to 100%
      minSubtotalCents: 0,
    });
    expect(over100).toEqual({ eligible: true, discountCents: 12000, finalCents: 0 });

    const negValue = computePromoDiscount({
      subtotalCents: 12000,
      discountType: "FIXED_CENTS",
      value: -2000,
      minSubtotalCents: 0,
    });
    expect(negValue).toEqual({ eligible: true, discountCents: 0, finalCents: 12000 });
  });

  it("derives effective voucher status including expiry boundary at expiresAt <= now", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");

    expect(
      resolveEffectiveVoucherStatus(
        {
          status: "ACTIVE",
          remainingAmountCents: 5000,
          expiresAt: new Date("2026-11-29T12:00:00.000Z"),
        },
        now,
      ),
    ).toBe("EXPIRED");

    expect(
      resolveEffectiveVoucherStatus(
        {
          status: "ACTIVE",
          remainingAmountCents: 5000,
          expiresAt: new Date("2026-11-29T12:00:01.000Z"),
        },
        now,
      ),
    ).toBe("ACTIVE");

    expect(
      resolveEffectiveVoucherStatus(
        {
          status: "ACTIVE",
          remainingAmountCents: 0,
          expiresAt: new Date("2027-11-29T12:00:00.000Z"),
        },
        now,
      ),
    ).toBe("REDEEMED");

    expect(
      resolveEffectiveVoucherStatus(
        {
          status: "CANCELLED",
          remainingAmountCents: 5000,
          expiresAt: new Date("2027-11-29T12:00:00.000Z"),
        },
        now,
      ),
    ).toBe("CANCELLED");
  });

  it("computes voucher balance restoration proportionally for cancellation tiers", () => {
    expect(computeVoucherRestorationCents({ discountCents: 7500, refundPercent: 100 })).toBe(7500);
    expect(computeVoucherRestorationCents({ discountCents: 7501, refundPercent: 50 })).toBe(3751);
    expect(computeVoucherRestorationCents({ discountCents: 7500, refundPercent: 0 })).toBe(0);
  });
});

describe("Atomic late-payment discount re-debit & partial-refund reversal state machine", () => {
  const now = new Date("2026-11-29T18:00:00.000Z");

  it("rejects late-payment voucher re-debit without qualifying when voucher is expired or depleted", async () => {
    const executedSql: string[] = [];
    const redemptionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const mockTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "red_1" }]),
      $executeRaw: vi.fn().mockImplementation((strings: TemplateStringsArray) => {
        executedSql.push(strings.join("?"));
        return Promise.resolve(0); // atomic UPDATE matched 0 rows
      }),
      bookingDiscountRedemption: {
        findUnique: vi.fn().mockResolvedValue({
          id: "red_1",
          bookingId: "bk_1",
          kind: "VOUCHER",
          code: "ES-CADEAU-TEST-1111",
          discountCents: 6000,
          status: "REVERSED",
          giftVoucherId: "gv_1",
          promoCodeId: null,
          referralCodeId: null,
          referralAttributionId: null,
        }),
        updateMany: redemptionUpdateMany,
      },
    } as unknown as Prisma.TransactionClient;

    const result = await qualifyBookingDiscountInTx(mockTx, { bookingId: "bk_1", now });
    expect(result).toEqual({
      ok: false,
      reason: "VOUCHER_REDEBIT_INSUFFICIENT_OR_EXPIRED",
      kind: "VOUCHER",
      code: "ES-CADEAU-TEST-1111",
    });
    expect(executedSql[0]).toContain('"expires_at" >');
    expect(executedSql[0]).toContain(`"status" = 'ACTIVE'::"VoucherStatus"`);
    expect(executedSql[0]).toContain('"remaining_amount_cents" >=');
    expect(redemptionUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects late-payment promo re-debit without qualifying when promo is inactive or exhausted", async () => {
    const executedSql: string[] = [];
    const redemptionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const mockTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "red_2" }]),
      $executeRaw: vi.fn().mockImplementation((strings: TemplateStringsArray) => {
        executedSql.push(strings.join("?"));
        return Promise.resolve(0);
      }),
      bookingDiscountRedemption: {
        findUnique: vi.fn().mockResolvedValue({
          id: "red_2",
          bookingId: "bk_2",
          kind: "PROMO",
          code: "WINTER20",
          discountCents: 2000,
          status: "REVERSED",
          giftVoucherId: null,
          promoCodeId: "promo_1",
          referralCodeId: null,
          referralAttributionId: null,
        }),
        updateMany: redemptionUpdateMany,
      },
    } as unknown as Prisma.TransactionClient;

    const result = await qualifyBookingDiscountInTx(mockTx, { bookingId: "bk_2", now });
    expect(result).toEqual({
      ok: false,
      reason: "PROMO_REDEBIT_UNAVAILABLE",
      kind: "PROMO",
      code: "WINTER20",
    });
    expect(executedSql[0]).toContain('"is_active" = true');
    expect(executedSql[0]).toContain('"valid_from" <=');
    expect(executedSql[0]).toContain('"valid_to"');
    expect(executedSql[0]).toContain('"max_redemptions"');
    expect(redemptionUpdateMany).not.toHaveBeenCalled();
  });

  it("atomically transitions REVERSED voucher back to QUALIFIED (and clears reversal fields) when re-debit succeeds", async () => {
    const redemptionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const mockTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "red_3" }]),
      $executeRaw: vi.fn().mockResolvedValue(1),
      bookingDiscountRedemption: {
        findUnique: vi.fn().mockResolvedValue({
          id: "red_3",
          bookingId: "bk_3",
          kind: "VOUCHER",
          code: "ES-CADEAU-OK-2222",
          discountCents: 5000,
          status: "REVERSED",
          giftVoucherId: "gv_3",
          promoCodeId: null,
          referralCodeId: null,
          referralAttributionId: null,
        }),
        updateMany: redemptionUpdateMany,
      },
    } as unknown as Prisma.TransactionClient;

    const result = await qualifyBookingDiscountInTx(mockTx, { bookingId: "bk_3", now });
    expect(result).toEqual({ ok: true, redebited: true });
    expect(redemptionUpdateMany).toHaveBeenCalledWith({
      where: { id: "red_3", status: "REVERSED" },
      data: {
        status: "QUALIFIED",
        reversedAt: null,
        reversalReason: null,
        restoredCents: 0,
        updatedAt: now,
      },
    });
  });

  it("keeps PROMO and REFERRAL redemptions in QUALIFIED state on partial (<100%) refund cancellations", async () => {
    const redemptionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const executeRaw = vi.fn().mockResolvedValue(1);
    const referralUpdateMany = vi.fn().mockResolvedValue({ count: 1 });

    const promoTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "red_p" }]),
      $executeRaw: executeRaw,
      bookingDiscountRedemption: {
        findUnique: vi.fn().mockResolvedValue({
          id: "red_p",
          bookingId: "bk_p",
          kind: "PROMO",
          code: "PARTIAL10",
          discountCents: 1000,
          status: "QUALIFIED",
          promoCodeId: "promo_p",
          giftVoucherId: null,
          referralCodeId: null,
          referralAttributionId: null,
        }),
        updateMany: redemptionUpdateMany,
      },
    } as unknown as Prisma.TransactionClient;

    const promoPartial = await reverseBookingDiscountInTx(promoTx, {
      bookingId: "bk_p",
      reason: "CANCELLED_CUSTOMER",
      refundPercent: 50,
      now,
    });
    expect(promoPartial).toEqual({
      reversed: false,
      status: "QUALIFIED",
      voucherRestoredCents: 0,
    });
    expect(redemptionUpdateMany).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();

    const referralTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "red_r" }]),
      $executeRaw: executeRaw,
      bookingDiscountRedemption: {
        findUnique: vi.fn().mockResolvedValue({
          id: "red_r",
          bookingId: "bk_r",
          kind: "REFERRAL",
          code: "ES-REF-TEST",
          discountCents: 1500,
          status: "QUALIFIED",
          promoCodeId: null,
          giftVoucherId: null,
          referralCodeId: "ref_1",
          referralAttributionId: "attr_1",
        }),
        updateMany: redemptionUpdateMany,
      },
      referralAttribution: { updateMany: referralUpdateMany },
    } as unknown as Prisma.TransactionClient;

    const referralPartial = await reverseBookingDiscountInTx(referralTx, {
      bookingId: "bk_r",
      reason: "CANCELLED_CUSTOMER",
      refundPercent: 50,
      now,
    });
    expect(referralPartial).toEqual({
      reversed: false,
      status: "QUALIFIED",
      voucherRestoredCents: 0,
    });
    expect(redemptionUpdateMany).not.toHaveBeenCalled();
    expect(referralUpdateMany).not.toHaveBeenCalled();
  });

  it("marks VOUCHER partial refund as PARTIALLY_REVERSED with restoredCents and stays idempotent on repeat", async () => {
    const redemptionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const executeRaw = vi.fn().mockResolvedValue(1);
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({
        id: "red_v",
        bookingId: "bk_v",
        kind: "VOUCHER",
        code: "ES-CADEAU-PART-1111",
        discountCents: 10000,
        status: "QUALIFIED",
        promoCodeId: null,
        giftVoucherId: "gv_v",
        referralCodeId: null,
        referralAttributionId: null,
      })
      .mockResolvedValueOnce({
        id: "red_v",
        bookingId: "bk_v",
        kind: "VOUCHER",
        code: "ES-CADEAU-PART-1111",
        discountCents: 10000,
        restoredCents: 5000,
        status: "PARTIALLY_REVERSED",
        promoCodeId: null,
        giftVoucherId: "gv_v",
        referralCodeId: null,
        referralAttributionId: null,
      });

    const voucherTx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "red_v" }]),
      $executeRaw: executeRaw,
      bookingDiscountRedemption: {
        findUnique,
        updateMany: redemptionUpdateMany,
      },
    } as unknown as Prisma.TransactionClient;

    const first = await reverseBookingDiscountInTx(voucherTx, {
      bookingId: "bk_v",
      reason: "CANCELLED_CUSTOMER",
      refundPercent: 50,
      now,
    });
    expect(first).toEqual({
      reversed: true,
      status: "PARTIALLY_REVERSED",
      voucherRestoredCents: 5000,
    });
    expect(redemptionUpdateMany).toHaveBeenCalledWith({
      where: { id: "red_v", status: { in: ["APPLIED", "QUALIFIED"] } },
      data: {
        status: "PARTIALLY_REVERSED",
        reversedAt: now,
        reversalReason: "CANCELLED_CUSTOMER",
        restoredCents: 5000,
        updatedAt: now,
      },
    });
    expect(executeRaw).toHaveBeenCalledTimes(1);

    // Repeat call is strictly idempotent and must not restore again
    const second = await reverseBookingDiscountInTx(voucherTx, {
      bookingId: "bk_v",
      reason: "CANCELLED_CUSTOMER",
      refundPercent: 50,
      now,
    });
    expect(second).toEqual({
      reversed: false,
      status: "PARTIALLY_REVERSED",
      voucherRestoredCents: 0,
    });
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });
});
