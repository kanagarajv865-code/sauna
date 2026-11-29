import { describe, expect, it } from "vitest";
import type { NotificationTemplateKey } from "@privesauna/db";
import {
  ConsoleEmailAdapter,
  createEmailAdapter,
  renderNotificationTemplate,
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
      }
    }
  });

  it("uses ConsoleEmailAdapter in console mode and suppresses real outbound delivery", async () => {
    const adapter = createEmailAdapter({
      EMAIL_PROVIDER: "console",
      EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
      POSTMARK_SERVER_TOKEN: undefined,
      RESEND_API_KEY: undefined,
    });
    expect(adapter).toBeInstanceOf(ConsoleEmailAdapter);

    const res = await adapter.send({
      to: "gast@eigensauna.local",
      subject: "Test",
      text: "Hallo",
    });
    expect(res.provider).toBe("console");
    expect(res.suppressed).toBe(true);
    expect((adapter as ConsoleEmailAdapter).getOutbox()).toHaveLength(1);
  });

  it("validates required tokens when switching to postmark or resend", () => {
    expect(() =>
      createEmailAdapter({
        EMAIL_PROVIDER: "postmark",
        EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
        POSTMARK_SERVER_TOKEN: undefined,
        RESEND_API_KEY: undefined,
      }),
    ).toThrow(/POSTMARK_SERVER_TOKEN/);

    expect(() =>
      createEmailAdapter({
        EMAIL_PROVIDER: "resend",
        EMAIL_FROM: "EigenSauna <no-reply@eigensauna.local>",
        POSTMARK_SERVER_TOKEN: undefined,
        RESEND_API_KEY: undefined,
      }),
    ).toThrow(/RESEND_API_KEY/);
  });
});
