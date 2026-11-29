import {
  prisma,
  type NotificationLog,
  type NotificationTemplateKey,
  type PrismaClient,
} from "@privesauna/db";
import { ApiError, isDemoModeEnabled, parseEnv, type AppEnv } from "@privesauna/shared";
import {
  renderNotificationTemplate,
  type NotificationTemplatePayload,
} from "./templates";

export * from "./templates";

export interface TransactionalEmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  templateId?: string;
  from?: string;
}

export interface EmailSendResult {
  provider: "console" | "postmark" | "resend";
  messageId: string;
  suppressed: boolean;
}

export interface EmailProviderAdapter {
  readonly provider: "console" | "postmark" | "resend";
  send(message: TransactionalEmailMessage): Promise<EmailSendResult>;
}

export class ConsoleEmailAdapter implements EmailProviderAdapter {
  public readonly provider = "console" as const;
  private readonly sent: TransactionalEmailMessage[] = [];
  private readonly logToConsoleOverride: boolean | undefined;

  constructor(options?: { logToConsole?: boolean }) {
    this.logToConsoleOverride = options?.logToConsole;
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    this.sent.push(message);
    const messageId = `console_${Date.now()}_${this.sent.length}`;
    const shouldLog =
      this.logToConsoleOverride ?? isDemoModeEnabled(process.env.DEMO_MODE);
    if (shouldLog) {
      console.info(
        JSON.stringify({
          ts: new Date().toISOString(),
          service: "eigensauna-demo-email",
          messageId,
          to: message.to,
          subject: message.subject,
          templateId: message.templateId ?? null,
          suppressed: true,
        }),
      );
    }
    return {
      provider: "console",
      messageId,
      suppressed: true,
    };
  }

  getOutbox(): readonly TransactionalEmailMessage[] {
    return this.sent;
  }
}

export class PostmarkEmailAdapter implements EmailProviderAdapter {
  public readonly provider = "postmark" as const;

  constructor(
    private readonly serverToken: string,
    private readonly defaultFrom: string,
  ) {}

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const res = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Postmark-Server-Token": this.serverToken,
      },
      body: JSON.stringify({
        From: message.from ?? this.defaultFrom,
        To: message.to,
        Subject: message.subject,
        TextBody: message.text,
        HtmlBody: message.html,
        MessageStream: "outbound",
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ApiError(502, "INTERNAL_ERROR", `Postmark delivery failed (${res.status}): ${body}`);
    }

    const json = (await res.json()) as { MessageID?: string };
    return {
      provider: "postmark",
      messageId: json.MessageID ?? `postmark_${Date.now()}`,
      suppressed: false,
    };
  }
}

export class ResendEmailAdapter implements EmailProviderAdapter {
  public readonly provider = "resend" as const;

  constructor(
    private readonly apiKey: string,
    private readonly defaultFrom: string,
  ) {}

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: message.from ?? this.defaultFrom,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ApiError(502, "INTERNAL_ERROR", `Resend delivery failed (${res.status}): ${body}`);
    }

    const json = (await res.json()) as { id?: string };
    return {
      provider: "resend",
      messageId: json.id ?? `resend_${Date.now()}`,
      suppressed: false,
    };
  }
}

export function createEmailAdapter(
  env: Pick<
    AppEnv,
    "EMAIL_PROVIDER" | "EMAIL_FROM" | "POSTMARK_SERVER_TOKEN" | "RESEND_API_KEY"
  > & { DEMO_MODE?: boolean } = parseEnv(),
): EmailProviderAdapter {
  if (env.EMAIL_PROVIDER === "console") {
    return new ConsoleEmailAdapter(
      env.DEMO_MODE !== undefined ? { logToConsole: env.DEMO_MODE } : undefined,
    );
  }
  if (env.EMAIL_PROVIDER === "postmark") {
    if (!env.POSTMARK_SERVER_TOKEN) {
      throw new ApiError(
        500,
        "INTERNAL_ERROR",
        "POSTMARK_SERVER_TOKEN is required when EMAIL_PROVIDER=postmark.",
      );
    }
    return new PostmarkEmailAdapter(env.POSTMARK_SERVER_TOKEN, env.EMAIL_FROM);
  }
  if (env.EMAIL_PROVIDER === "resend") {
    if (!env.RESEND_API_KEY) {
      throw new ApiError(
        500,
        "INTERNAL_ERROR",
        "RESEND_API_KEY is required when EMAIL_PROVIDER=resend.",
      );
    }
    return new ResendEmailAdapter(env.RESEND_API_KEY, env.EMAIL_FROM);
  }
  return new ConsoleEmailAdapter();
}

export interface SendTransactionalNotificationInput {
  idempotencyKey: string;
  templateKey: NotificationTemplateKey;
  locale?: string | null;
  recipientEmail: string;
  recipientName?: string | null;
  payload: NotificationTemplatePayload;
  bookingId?: string | null;
  partnerOrgId?: string | null;
  scheduledFor?: Date;
  client?: PrismaClient;
  adapter?: EmailProviderAdapter;
}

/**
 * Idempotently persists a NotificationLog entry and delivers it immediately
 * when `scheduledFor <= now`. Safe to call multiple times with the same
 * `idempotencyKey` — duplicate deliveries are skipped.
 */
export async function sendTransactionalNotification(
  input: SendTransactionalNotificationInput,
): Promise<{ log: NotificationLog; deduplicated: boolean }> {
  const client = input.client ?? prisma;
  const existing = await client.notificationLog.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return { log: existing, deduplicated: true };
  }

  const locale = input.locale ?? "nl";
  const rendered = renderNotificationTemplate(input.templateKey, locale, {
    ...input.payload,
    recipientName: input.recipientName ?? input.payload.recipientName ?? null,
  });

  const adapter = input.adapter ?? createEmailAdapter();
  const scheduledFor = input.scheduledFor ?? new Date();
  const now = new Date();

  let created: NotificationLog;
  try {
    created = await client.notificationLog.create({
      data: {
        idempotencyKey: input.idempotencyKey,
        templateKey: input.templateKey,
        locale,
        recipientEmail: input.recipientEmail.trim().toLowerCase(),
        recipientName: input.recipientName ?? null,
        subject: rendered.subject,
        textBody: rendered.text,
        htmlBody: rendered.html,
        provider: adapter.provider,
        status: "PENDING",
        bookingId: input.bookingId ?? null,
        partnerOrgId: input.partnerOrgId ?? null,
        scheduledFor,
      },
    });
  } catch (err) {
    const race = await client.notificationLog.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (race) {
      return { log: race, deduplicated: true };
    }
    throw err;
  }

  if (scheduledFor.getTime() > now.getTime()) {
    return { log: created, deduplicated: false };
  }

  const delivered = await deliverNotificationLog(created, client, adapter);
  return { log: delivered, deduplicated: false };
}

export async function deliverNotificationLog(
  log: NotificationLog,
  client: PrismaClient = prisma,
  adapter: EmailProviderAdapter = createEmailAdapter(),
): Promise<NotificationLog> {
  try {
    const result = await adapter.send({
      to: log.recipientEmail,
      subject: log.subject,
      text: log.textBody,
      html: log.htmlBody,
      templateId: log.templateKey,
    });

    return await client.notificationLog.update({
      where: { id: log.id },
      data: {
        provider: result.provider,
        status: result.suppressed ? "SUPPRESSED" : "SENT",
        externalMessageId: result.messageId,
        attempts: { increment: 1 },
        lastError: null,
        sentAt: new Date(),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return await client.notificationLog.update({
      where: { id: log.id },
      data: {
        provider: adapter.provider,
        status: "FAILED",
        attempts: { increment: 1 },
        lastError: message.slice(0, 500),
      },
    });
  }
}

export async function resendNotificationLog(
  notificationId: string,
  client: PrismaClient = prisma,
  adapter: EmailProviderAdapter = createEmailAdapter(),
): Promise<NotificationLog> {
  const log = await client.notificationLog.findUnique({ where: { id: notificationId } });
  if (!log) {
    throw new ApiError(404, "NOT_FOUND", "Notificatie niet gevonden.");
  }
  return deliverNotificationLog(log, client, adapter);
}

export interface SweepNotificationsResult {
  reminders24hSent: number;
  reminders2hSent: number;
  reviewInvitesSent: number;
  pendingDelivered: number;
}

/**
 * Periodic worker sweep:
 * 1. Sends 24h pre-arrival reminders for CONFIRMED bookings starting in 22h..25h.
 * 2. Sends 2h pre-arrival reminders for CONFIRMED bookings starting in 1h30m..2h30m.
 * 3. Sends post-visit review invites for bookings ended >2h ago (within last 7 days) without a review.
 * 4. Delivers any due PENDING NotificationLog rows (`scheduledFor <= now`).
 *
 * Strictly idempotent via unique `idempotencyKey`.
 */
export async function sweepDueNotifications(options?: {
  now?: Date;
  appUrl?: string;
  client?: PrismaClient;
  adapter?: EmailProviderAdapter;
}): Promise<SweepNotificationsResult> {
  const client = options?.client ?? prisma;
  const env = parseEnv();
  const adapter = options?.adapter ?? createEmailAdapter(env);
  const now = options?.now ?? new Date();
  const appUrl = (options?.appUrl ?? env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "");

  const window24Start = new Date(now.getTime() + 22 * 60 * 60_000);
  const window24End = new Date(now.getTime() + 25 * 60 * 60_000);
  const window2Start = new Date(now.getTime() + 90 * 60_000);
  const window2End = new Date(now.getTime() + 150 * 60_000);
  const reviewMinEnd = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
  const reviewMaxEnd = new Date(now.getTime() - 2 * 60 * 60_000);

  const [bookings24h, bookings2h, bookingsForReview, duePending] = await Promise.all([
    client.booking.findMany({
      where: {
        status: "CONFIRMED",
        guestStartUtc: { gte: window24Start, lte: window24End },
      },
      include: {
        location: { select: { name: true, city: true } },
        suite: { select: { name: true } },
        customer: { select: { locale: true } },
      },
    }),
    client.booking.findMany({
      where: {
        status: "CONFIRMED",
        guestStartUtc: { gte: window2Start, lte: window2End },
      },
      include: {
        location: { select: { name: true, city: true } },
        suite: { select: { name: true } },
        customer: { select: { locale: true } },
      },
    }),
    client.booking.findMany({
      where: {
        status: { in: ["CONFIRMED", "COMPLETED"] },
        guestEndUtc: { gte: reviewMinEnd, lte: reviewMaxEnd },
        review: null,
      },
      include: {
        location: { select: { name: true, city: true, slug: true } },
        suite: { select: { name: true } },
        customer: { select: { locale: true } },
      },
    }),
    client.notificationLog.findMany({
      where: { status: "PENDING", scheduledFor: { lte: now } },
      orderBy: { scheduledFor: "asc" },
      take: 100,
    }),
  ]);

  let reminders24hSent = 0;
  for (const b of bookings24h) {
    const res = await sendTransactionalNotification({
      idempotencyKey: `reminder-24h:${b.id}`,
      templateKey: "BOOKING_REMINDER_24H",
      locale: b.customer?.locale ?? "nl",
      recipientEmail: b.customerEmail,
      recipientName: b.customerName,
      bookingId: b.id,
      partnerOrgId: b.partnerOrgId,
      payload: {
        bookingNumber: b.bookingNumber,
        locationName: b.location.name,
        city: b.location.city,
        suiteName: b.suite.name,
        startUtc: b.guestStartUtc,
        actionUrl: `${appUrl}/nl/account`,
      },
      client,
      adapter,
    });
    if (!res.deduplicated) reminders24hSent += 1;
  }

  let reminders2hSent = 0;
  for (const b of bookings2h) {
    const res = await sendTransactionalNotification({
      idempotencyKey: `reminder-2h:${b.id}`,
      templateKey: "BOOKING_REMINDER_2H",
      locale: b.customer?.locale ?? "nl",
      recipientEmail: b.customerEmail,
      recipientName: b.customerName,
      bookingId: b.id,
      partnerOrgId: b.partnerOrgId,
      payload: {
        bookingNumber: b.bookingNumber,
        locationName: b.location.name,
        city: b.location.city,
        suiteName: b.suite.name,
        startUtc: b.guestStartUtc,
      },
      client,
      adapter,
    });
    if (!res.deduplicated) reminders2hSent += 1;
  }

  let reviewInvitesSent = 0;
  for (const b of bookingsForReview) {
    const res = await sendTransactionalNotification({
      idempotencyKey: `review-invite:${b.id}`,
      templateKey: "REVIEW_INVITE",
      locale: b.customer?.locale ?? "nl",
      recipientEmail: b.customerEmail,
      recipientName: b.customerName,
      bookingId: b.id,
      partnerOrgId: b.partnerOrgId,
      payload: {
        bookingNumber: b.bookingNumber,
        locationName: b.location.name,
        suiteName: b.suite.name,
        actionUrl: `${appUrl}/nl/account`,
      },
      client,
      adapter,
    });
    if (!res.deduplicated) reviewInvitesSent += 1;
  }

  let pendingDelivered = 0;
  for (const item of duePending) {
    const delivered = await deliverNotificationLog(item, client, adapter);
    if (delivered.status === "SENT") {
      pendingDelivered += 1;
    }
  }

  return {
    reminders24hSent,
    reminders2hSent,
    reviewInvitesSent,
    pendingDelivered,
  };
}
