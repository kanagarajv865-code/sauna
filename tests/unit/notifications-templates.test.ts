import { describe, expect, it, vi } from "vitest";
import type { NotificationLog, NotificationTemplateKey, PrismaClient } from "@privesauna/db";
import {
  ConsoleEmailAdapter,
  createEmailAdapter,
  deliverNotificationLog,
  isNonRoutableEmail,
  normalizeNotificationLocale,
  renderNotificationTemplate,
  resendNotificationLog,
  sanitizeActionUrl,
  sanitizeHeaderValue,
  sendTransactionalNotification,
  sweepDueNotifications,
  type EmailProviderAdapter,
} from "@privesauna/notifications";

const ALL_TEMPLATES: NotificationTemplateKey[] = [
  "BOOKING_CONFIRMED_GUEST",
  "BOOKING_CONFIRMED_PARTNER",
  "BOOKING_CANCELLED_GUEST",
  "BOOKING_CANCELLED_PARTNER",
  "BOOKING_REMINDER_24H",
  "BOOKING_REMINDER_2H",
  "REVIEW_INVITE",
  "CONFLICT_ALERT",
  "PARTNER_LOCATION_APPROVED",
  "PARTNER_LOCATION_REJECTED",
  "PAYOUT_STATEMENT",
];

function createInMemoryNotificationPrisma() {
  const logs = new Map<string, NotificationLog>();
  let idSeq = 0;

  const findById = (id: string) => logs.get(id) ?? null;
  const findByKey = (key: string) => {
    for (const row of logs.values()) {
      if (row.idempotencyKey === key) return row;
    }
    return null;
  };

  const mock = {
    notificationLog: {
      findUnique: vi.fn(
        async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
          if (where.id) return findById(where.id);
          if (where.idempotencyKey) return findByKey(where.idempotencyKey);
          return null;
        },
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const found = findById(where.id);
        if (!found) throw new Error(`Not found: ${where.id}`);
        return found;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const key = String(data.idempotencyKey);
        if (findByKey(key)) {
          throw new Error("Unique constraint failed on idempotencyKey");
        }
        idSeq += 1;
        const now = new Date();
        const record: NotificationLog = {
          id: `nl_${idSeq}`,
          idempotencyKey: key,
          templateKey: data.templateKey as NotificationTemplateKey,
          locale: String(data.locale ?? "nl"),
          recipientEmail: String(data.recipientEmail),
          recipientName: (data.recipientName as string | null) ?? null,
          subject: String(data.subject),
          textBody: String(data.textBody),
          htmlBody: String(data.htmlBody),
          provider: String(data.provider ?? "console"),
          externalMessageId: null,
          status: (data.status as NotificationLog["status"]) ?? "PENDING",
          attempts: Number(data.attempts ?? 0),
          lastError: null,
          bookingId: (data.bookingId as string | null) ?? null,
          partnerOrgId: (data.partnerOrgId as string | null) ?? null,
          scheduledFor: (data.scheduledFor as Date) ?? now,
          sentAt: null,
          createdAt: now,
          updatedAt: now,
        };
        logs.set(record.id, record);
        return { ...record };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; attempts?: number; status?: string };
          data: { attempts?: { increment: number } };
        }) => {
          const row = findById(where.id);
          if (!row) return { count: 0 };
          if (where.attempts !== undefined && row.attempts !== where.attempts) {
            return { count: 0 };
          }
          if (where.status !== undefined && row.status !== where.status) {
            return { count: 0 };
          }
          if (data.attempts?.increment) {
            row.attempts += data.attempts.increment;
            row.updatedAt = new Date();
          }
          return { count: 1 };
        },
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<NotificationLog>;
        }) => {
          const row = findById(where.id);
          if (!row) throw new Error(`Not found: ${where.id}`);
          Object.assign(row, data, { updatedAt: new Date() });
          return { ...row };
        },
      ),
      findMany: vi.fn(async () => [] as NotificationLog[]),
    },
    booking: {
      findMany: vi.fn(async () => []),
    },
    bookingConflict: {
      findMany: vi.fn(async () => []),
    },
  };

  return { mock, client: mock as unknown as PrismaClient, logs };
}

describe("Phase 8: Transactional notification templates & adapters", () => {
  it("renders all 11 EigenSauna templates cleanly across nl, en, and de", () => {
    for (const templateKey of ALL_TEMPLATES) {
      for (const locale of ["nl", "en", "de"] as const) {
        const rendered = renderNotificationTemplate(templateKey, locale, {
          recipientName: "Sanne <script>alert(1)</script>",
          bookingNumber: "ES-2026-00099",
          locationName: "EigenSauna Veluwe",
          suiteName: "Bos Suite",
          city: "Apeldoorn",
          startUtc: new Date("2026-12-15T14:00:00Z"),
          totalCents: 18900,
          refundCents: 18900,
          netCents: 16065,
          sepaReference: "SEPA-TEST-1",
          payoutPeriodLabel: "2026-11-01 t/m 2026-11-30",
          reason: "Testreden",
          actionUrl: "http://localhost:3000/nl/account",
        });

        expect(rendered.subject.length).toBeGreaterThan(5);
        expect(rendered.text.length).toBeGreaterThan(20);
        expect(rendered.html).toContain("EigenSauna");
        // HTML must escape untrusted user input
        expect(rendered.html).not.toContain("<script>");
        expect(rendered.html).toContain("&lt;script&gt;");
        // Plain text must never emit triple blank lines
        expect(rendered.text).not.toContain("\n\n\n");
      }
    }
  });

  it("localizes headers, labels, buttons, and fallbacks properly for en and de", () => {
    for (const templateKey of ALL_TEMPLATES) {
      const en = renderNotificationTemplate(templateKey, "en-GB", {
        bookingNumber: "ES-2026-00099",
        startUtc: new Date("2026-12-15T14:00:00Z"),
        totalCents: 18900,
        refundCents: 18900,
        netCents: 16065,
        sepaReference: "SEPA-1",
        reason: "Guest requested change",
        actionUrl: "https://eigensauna.nl/en/account",
      });
      const de = renderNotificationTemplate(templateKey, "de-DE", {
        bookingNumber: "ES-2026-00099",
        startUtc: new Date("2026-12-15T14:00:00Z"),
        totalCents: 18900,
        refundCents: 18900,
        netCents: 16065,
        sepaReference: "SEPA-1",
        reason: "Terminänderung",
        actionUrl: "https://eigensauna.nl/de/account",
      });

      for (const rendered of [en, de]) {
        expect(rendered.html).not.toContain("Privé wellness in Nederland");
        expect(rendered.html).not.toContain("Onbekende locatie");
        expect(rendered.html).not.toContain("Bekijk opdrachten");
        expect(rendered.html).not.toContain("Ga naar partnerportaal");
        expect(rendered.html).not.toContain("Bekijk kalender &amp; conflicten");
        expect(rendered.html).not.toContain("Uitbetalingsoverzicht bekijken");
        expect(rendered.text).not.toContain("Totaalbedrag:");
        expect(rendered.text).not.toContain("Boekingsnummer:");
      }
    }

    // BOOKING_CANCELLED_PARTNER includes reason across locales
    const partnerCancel = renderNotificationTemplate("BOOKING_CANCELLED_PARTNER", "en", {
      bookingNumber: "ES-2026-00099",
      locationName: "EigenSauna Veluwe",
      suiteName: "Bos Suite",
      reason: "Illness",
    });
    expect(partnerCancel.text).toContain("Reason: Illness");
    expect(partnerCancel.html).toContain("Reason: Illness");

    // PAYOUT_STATEMENT without period label has no double spaces in subject
    const payoutNoPeriod = renderNotificationTemplate("PAYOUT_STATEMENT", "nl", {
      netCents: 15000,
      sepaReference: "SEPA-42",
    });
    expect(payoutNoPeriod.subject).not.toContain("  ");
  });

  it("normalizes BCP-47 locales and strips unsafe URLs and header CRLF injections", () => {
    expect(normalizeNotificationLocale("NL")).toBe("nl");
    expect(normalizeNotificationLocale("en-US")).toBe("en");
    expect(normalizeNotificationLocale("de_AT")).toBe("de");
    expect(normalizeNotificationLocale("fr-FR")).toBe("nl");
    expect(normalizeNotificationLocale(null)).toBe("nl");

    expect(sanitizeActionUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeActionUrl("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(sanitizeActionUrl("https://eigensauna.nl/nl/account")).toBe(
      "https://eigensauna.nl/nl/account",
    );
    expect(sanitizeHeaderValue("Hello\r\nBcc: attacker@evil.test\0")).toBe(
      "Hello Bcc: attacker@evil.test",
    );

    const rendered = renderNotificationTemplate("BOOKING_CONFIRMED_GUEST", "nl", {
      bookingNumber: "ES-2026-1\r\nBcc: evil@example.com",
      locationName: "Veluwe\nSpa",
      actionUrl: "javascript:alert(document.cookie)",
    });
    expect(rendered.subject).not.toMatch(/[\r\n\0]/);
    expect(rendered.html).not.toContain("javascript:");
    expect(rendered.text).not.toContain("javascript:");
  });

  it("uses ConsoleEmailAdapter in console mode, generates unique IDs, and bounds outbox", async () => {
    const adapter = createEmailAdapter({
      EMAIL_PROVIDER: "console",
      EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
      POSTMARK_SERVER_TOKEN: undefined,
      RESEND_API_KEY: undefined,
    });
    expect(adapter).toBeInstanceOf(ConsoleEmailAdapter);

    const res = await adapter.send({
      to: "Gast@EigenSauna.local\r\n",
      subject: "Test\r\nInjected: yes",
      text: "Hallo",
    });
    expect(res.provider).toBe("console");
    expect(res.suppressed).toBe(true);
    const outbox = (adapter as ConsoleEmailAdapter).getOutbox();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe("gast@eigensauna.local");
    expect(outbox[0]?.from).toBe("EigenSauna <no-reply@eigensauna.local>");
    expect(outbox[0]?.subject).not.toMatch(/[\r\n]/);

    // Distinct fresh instances generate distinct messageIds even in the same ms
    const a1 = new ConsoleEmailAdapter({ demoMode: false, maxOutboxSize: 2 });
    const a2 = new ConsoleEmailAdapter({ demoMode: false, maxOutboxSize: 2 });
    const [m1, m2] = await Promise.all([
      a1.send({ to: "a@eigensauna.local", subject: "S1", text: "T1" }),
      a2.send({ to: "a@eigensauna.local", subject: "S2", text: "T2" }),
    ]);
    expect(m1.messageId).not.toBe(m2.messageId);

    // Bounded outbox evicts oldest messages
    await a1.send({ to: "b@eigensauna.local", subject: "S2", text: "T2" });
    await a1.send({ to: "c@eigensauna.local", subject: "S3", text: "T3" });
    expect(a1.getOutbox().map((m) => m.subject)).toEqual(["S2", "S3"]);
  });

  it("forces ConsoleEmailAdapter in DEMO_MODE and rejects missing/whitespace provider tokens", () => {
    const demoAdapter = createEmailAdapter({
      DEMO_MODE: true,
      EMAIL_PROVIDER: "postmark",
      EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
      POSTMARK_SERVER_TOKEN: "pm-live-token",
      RESEND_API_KEY: "re-live-token",
    });
    expect(demoAdapter).toBeInstanceOf(ConsoleEmailAdapter);

    expect(() =>
      createEmailAdapter({
        EMAIL_PROVIDER: "postmark",
        EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
        POSTMARK_SERVER_TOKEN: "   ",
        RESEND_API_KEY: undefined,
      }),
    ).toThrow(/POSTMARK_SERVER_TOKEN/);

    expect(() =>
      createEmailAdapter({
        EMAIL_PROVIDER: "resend",
        EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
        POSTMARK_SERVER_TOKEN: undefined,
        RESEND_API_KEY: "   ",
      }),
    ).toThrow(/RESEND_API_KEY/);
  });

  it("identifies RFC 2606 .invalid addresses as non-routable", () => {
    expect(isNonRoutableEmail("anon-1234@deleted.eigensauna.invalid")).toBe(true);
    expect(isNonRoutableEmail("user@invalid")).toBe(true);
    expect(isNonRoutableEmail("gast@eigensauna.local")).toBe(false);
    expect(isNonRoutableEmail("not-an-email")).toBe(true);
  });

  it("persists normalized locale, validates recipient email, pre-claims immediate sends, and suppresses .invalid recipients", async () => {
    const { client } = createInMemoryNotificationPrisma();
    const sendSpy = vi.fn(async () => ({
      provider: "postmark" as const,
      messageId: "pm_1",
      suppressed: false,
    }));
    const liveMockAdapter: EmailProviderAdapter = {
      provider: "postmark",
      send: sendSpy,
    };

    // Rejects invalid / CRLF recipient emails
    await expect(
      sendTransactionalNotification({
        idempotencyKey: "bad-email",
        templateKey: "BOOKING_CONFIRMED_GUEST",
        recipientEmail: "gast@eigensauna.local\r\nBcc:evil@x.test",
        payload: { bookingNumber: "ES-1" },
        client,
        adapter: liveMockAdapter,
      }),
    ).rejects.toThrow(/e-mailadres/);

    // Normalizes locale ("EN-gb" -> "en") and pre-claims attempts=1
    const ok = await sendTransactionalNotification({
      idempotencyKey: "norm-locale",
      templateKey: "BOOKING_CONFIRMED_GUEST",
      locale: "EN-gb",
      recipientEmail: " Gast@EigenSauna.local ",
      payload: { bookingNumber: "ES-2", locationName: "Veluwe" },
      client,
      adapter: liveMockAdapter,
    });
    expect(ok.deduplicated).toBe(false);
    expect(ok.log.locale).toBe("en");
    expect(ok.log.recipientEmail).toBe("gast@eigensauna.local");
    expect(ok.log.attempts).toBe(1);
    expect(ok.log.status).toBe("SENT");
    expect(sendSpy).toHaveBeenCalledTimes(1);

    // Non-routable GDPR-anonymized recipient is suppressed without calling external provider
    const anon = await sendTransactionalNotification({
      idempotencyKey: "anon-recipient",
      templateKey: "BOOKING_CANCELLED_GUEST",
      locale: "nl",
      recipientEmail: "anon-abc123@deleted.eigensauna.invalid",
      payload: { bookingNumber: "ES-3" },
      client,
      adapter: liveMockAdapter,
    });
    expect(anon.log.status).toBe("SUPPRESSED");
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });

  it("prevents concurrent double-delivery via atomic claim and guards resending already-SENT logs", async () => {
    const { client, logs } = createInMemoryNotificationPrisma();
    const adapter = new ConsoleEmailAdapter({ demoMode: false });

    const future = new Date("2027-01-01T12:00:00Z");
    const scheduled = await sendTransactionalNotification({
      idempotencyKey: "sched-race",
      templateKey: "BOOKING_REMINDER_24H",
      locale: "nl",
      recipientEmail: "gast@eigensauna.local",
      payload: { bookingNumber: "ES-RACE" },
      scheduledFor: future,
      now: new Date("2027-01-01T10:00:00Z"),
      client,
      adapter,
    });
    expect(scheduled.log.status).toBe("PENDING");
    expect(scheduled.log.attempts).toBe(0);
    expect(adapter.getOutbox()).toHaveLength(0);

    // Two concurrent workers see the same PENDING snapshot and attempt delivery simultaneously
    const snapshot = { ...scheduled.log };
    await Promise.all([
      deliverNotificationLog(snapshot, client, adapter, { onlyIfPending: true, now: future }),
      deliverNotificationLog(snapshot, client, adapter, { onlyIfPending: true, now: future }),
    ]);
    expect(adapter.getOutbox()).toHaveLength(1);

    // Mark as SENT and verify resendNotificationLog throws 409 CONFLICT
    const row = logs.get(scheduled.log.id)!;
    row.status = "SENT";
    await expect(resendNotificationLog(row.id, client, adapter)).rejects.toThrow(/al verzonden/);

    // Mark as FAILED and verify resend succeeds
    row.status = "FAILED";
    row.lastError = "Timeout";
    const retried = await resendNotificationLog(row.id, client, adapter);
    expect(retried.status).toBe("SUPPRESSED");
    expect(retried.lastError).toBeNull();
    expect(adapter.getOutbox()).toHaveLength(2);
  });

  it("sweeps reminders, review invites, and OPEN conflict alerts with localized URLs and accurate counters", async () => {
    const { mock, client } = createInMemoryNotificationPrisma();
    const adapter = new ConsoleEmailAdapter({ demoMode: false });
    const now = new Date("2027-03-10T10:00:00Z");

    // 1) 24h reminder booking with German guest locale
    mock.booking.findMany
      .mockResolvedValueOnce([
        {
          id: "bk_24h",
          bookingNumber: "ES-24H",
          partnerOrgId: "org_1",
          customerName: "Hans",
          customerEmail: "hans@eigensauna.local",
          guestStartUtc: new Date(now.getTime() + 24 * 60 * 60_000),
          location: { name: "Veluwe Spa", city: "Apeldoorn" },
          suite: { name: "Wald Suite" },
          customer: { locale: "de" },
        },
      ])
      // 2) 2h reminder booking
      .mockResolvedValueOnce([])
      // 3) Review invite booking with English guest locale
      .mockResolvedValueOnce([
        {
          id: "bk_rev",
          bookingNumber: "ES-REV",
          partnerOrgId: "org_1",
          customerName: "Emma",
          customerEmail: "emma@eigensauna.local",
          guestStartUtc: new Date(now.getTime() - 6 * 60 * 60_000),
          location: { name: "Veluwe Spa", city: "Apeldoorn", slug: "veluwe-spa" },
          suite: { name: "Forest Suite" },
          customer: { locale: "en" },
        },
      ]);

    // 4) OPEN booking conflict
    mock.bookingConflict.findMany.mockResolvedValueOnce([
      {
        id: "conf_1",
        summary: "Google Calendar overlap detected",
        booking: { id: "bk_24h", bookingNumber: "ES-24H" },
        suite: {
          name: "Wald Suite",
          location: {
            name: "Veluwe Spa",
            partnerOrg: {
              id: "org_1",
              tradeName: "Veluwe Wellness",
              members: [
                {
                  user: {
                    email: "owner@eigensauna.local",
                    name: "Owner",
                    locale: "en",
                  },
                },
              ],
            },
          },
        },
      },
    ]);

    const result = await sweepDueNotifications({
      now,
      appUrl: "https://eigensauna.nl",
      client,
      adapter,
    });

    expect(result).toEqual({
      reminders24hSent: 1,
      reminders2hSent: 0,
      reviewInvitesSent: 1,
      conflictAlertsSent: 1,
      pendingDelivered: 0,
    });

    const outbox = adapter.getOutbox();
    expect(outbox).toHaveLength(3);
    expect(outbox[0]?.text).toContain("https://eigensauna.nl/de/account");
    expect(outbox[1]?.text).toContain("https://eigensauna.nl/en/account");
    expect(outbox[2]?.templateId).toBe("CONFLICT_ALERT");
    expect(outbox[2]?.text).toContain("https://eigensauna.nl/en/partner/kalender");
    expect(outbox[2]?.text).toContain("Google Calendar overlap detected");

    // Failed delivery must not be counted as sent
    const failingAdapter: EmailProviderAdapter = {
      provider: "postmark",
      send: vi.fn(async () => {
        throw new Error("Provider 503");
      }),
    };
    mock.booking.findMany
      .mockResolvedValueOnce([
        {
          id: "bk_fail",
          bookingNumber: "ES-FAIL",
          partnerOrgId: "org_1",
          customerName: "Piet",
          customerEmail: "piet@eigensauna.local",
          guestStartUtc: new Date(now.getTime() + 24 * 60 * 60_000),
          location: { name: "Veluwe Spa", city: "Apeldoorn" },
          suite: { name: "Bos Suite" },
          customer: { locale: "nl" },
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    mock.bookingConflict.findMany.mockResolvedValueOnce([]);

    const failSweep = await sweepDueNotifications({
      now,
      appUrl: "https://eigensauna.nl",
      client,
      adapter: failingAdapter,
    });
    expect(failSweep.reminders24hSent).toBe(0);
  });
});
