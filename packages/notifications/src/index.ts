import crypto from "node:crypto";
import {
  prisma,
  type NotificationLog,
  type NotificationTemplateKey,
  type PrismaClient,
} from "@privesauna/db";
import { ApiError, isDemoModeEnabled, parseEnv, type AppEnv } from "@privesauna/shared";
import {
  normalizeNotificationLocale,
  renderNotificationTemplate,
  sanitizeHeaderValue,
  type NotificationTemplatePayload,
} from "./templates";

export * from "./templates";

const DEFAULT_EMAIL_FROM = "EigenSauna <no-reply@eigensauna.local>";
const PROVIDER_FETCH_TIMEOUT_MS = 10_000;
const STALE_PENDING_CLAIM_MS = 5 * 60_000;
const DEFAULT_MAX_OUTBOX_SIZE = 500;
const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export interface ConsoleEmailAdapterOptions {
  defaultFrom?: string;
  demoMode?: boolean;
  logToConsole?: boolean;
  maxOutboxSize?: number;
}

export function isNonRoutableEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex === -1) return true;
  const domain = normalized.slice(atIndex + 1);
  return domain === "invalid" || domain.endsWith(".invalid");
}

function normalizeAndValidateRecipientEmail(rawEmail: string): string {
  const trimmed = rawEmail.trim().toLowerCase();
  if (!trimmed || /[\r\n\0]/.test(trimmed) || !SIMPLE_EMAIL_REGEX.test(trimmed)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldig ontvanger e-mailadres.");
  }
  return trimmed;
}

export class ConsoleEmailAdapter implements EmailProviderAdapter {
  public readonly provider = "console" as const;
  private readonly sent: TransactionalEmailMessage[] = [];
  private readonly defaultFrom: string;
  private readonly demoMode: boolean | undefined;
  private readonly maxOutboxSize: number;
  private seq = 0;

  constructor(options?: ConsoleEmailAdapterOptions) {
    this.defaultFrom = options?.defaultFrom ?? DEFAULT_EMAIL_FROM;
    this.demoMode = options?.demoMode ?? options?.logToConsole;
    this.maxOutboxSize = Math.max(1, options?.maxOutboxSize ?? DEFAULT_MAX_OUTBOX_SIZE);
  }

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const normalized: TransactionalEmailMessage = {
      ...message,
      to: sanitizeHeaderValue(message.to).toLowerCase(),
      from: sanitizeHeaderValue(message.from ?? this.defaultFrom),
      subject: sanitizeHeaderValue(message.subject),
    };
    this.seq += 1;
    if (this.sent.length >= this.maxOutboxSize) {
      this.sent.shift();
    }
    this.sent.push(normalized);

    const messageId = `console_${Date.now()}_${this.seq}_${crypto.randomBytes(4).toString("hex")}`;
    const shouldLog =
      this.demoMode !== undefined ? this.demoMode : isDemoModeEnabled(process.env.DEMO_MODE);
    if (shouldLog) {
      console.info(
        JSON.stringify({
          ts: new Date().toISOString(),
          service: "eigensauna-demo-email",
          messageId,
          from: normalized.from,
          to: normalized.to,
          subject: normalized.subject,
          templateId: normalized.templateId ?? null,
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
    const to = sanitizeHeaderValue(message.to).toLowerCase();
    const from = sanitizeHeaderValue(message.from ?? this.defaultFrom);
    const subject = sanitizeHeaderValue(message.subject);

    const res = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Postmark-Server-Token": this.serverToken,
      },
      body: JSON.stringify({
        From: from,
        To: to,
        Subject: subject,
        TextBody: message.text,
        HtmlBody: message.html,
        MessageStream: "outbound",
      }),
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ApiError(502, "INTERNAL_ERROR", `Postmark delivery failed (${res.status}): ${body}`);
    }

    const json = (await res.json().catch(() => ({}))) as { MessageID?: string };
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
    const to = sanitizeHeaderValue(message.to).toLowerCase();
    const from = sanitizeHeaderValue(message.from ?? this.defaultFrom);
    const subject = sanitizeHeaderValue(message.subject);

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text: message.text,
        html: message.html,
      }),
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ApiError(502, "INTERNAL_ERROR", `Resend delivery failed (${res.status}): ${body}`);
    }

    const json = (await res.json().catch(() => ({}))) as { id?: string };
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
  if (env.DEMO_MODE || env.EMAIL_PROVIDER === "console") {
    return new ConsoleEmailAdapter({
      defaultFrom: env.EMAIL_FROM,
      ...(env.DEMO_MODE !== undefined ? { demoMode: env.DEMO_MODE } : {}),
    });
  }
  if (env.EMAIL_PROVIDER === "postmark") {
    const token = env.POSTMARK_SERVER_TOKEN?.trim();
    if (!token) {
      throw new ApiError(
        500,
        "INTERNAL_ERROR",
        "POSTMARK_SERVER_TOKEN is required when EMAIL_PROVIDER=postmark.",
      );
    }
    return new PostmarkEmailAdapter(token, env.EMAIL_FROM);
  }
  if (env.EMAIL_PROVIDER === "resend") {
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw new ApiError(
        500,
        "INTERNAL_ERROR",
        "RESEND_API_KEY is required when EMAIL_PROVIDER=resend.",
      );
    }
    return new ResendEmailAdapter(apiKey, env.EMAIL_FROM);
  }
  return new ConsoleEmailAdapter({ defaultFrom: env.EMAIL_FROM });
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
  now?: Date;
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
  const recipientEmail = normalizeAndValidateRecipientEmail(input.recipientEmail);

  const existing = await client.notificationLog.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return { log: existing, deduplicated: true };
  }

  const locale = normalizeNotificationLocale(input.locale);
  const rendered = renderNotificationTemplate(input.templateKey, locale, {
    ...input.payload,
    recipientName: input.recipientName ?? input.payload.recipientName ?? null,
  });

  const adapter = input.adapter ?? createEmailAdapter();
  const now = input.now ?? new Date();
  const scheduledFor = input.scheduledFor ?? now;
  const deliverImmediately = scheduledFor.getTime() <= now.getTime();

  let created: NotificationLog;
  try {
    created = await client.notificationLog.create({
      data: {
        idempotencyKey: input.idempotencyKey,
        templateKey: input.templateKey,
        locale,
        recipientEmail,
        recipientName: input.recipientName?.trim() || null,
        subject: rendered.subject,
        textBody: rendered.text,
        htmlBody: rendered.html,
        provider: adapter.provider,
        status: "PENDING",
        // Pre-claim immediate sends (attempts=1) so a concurrent sweep never double-sends them.
        attempts: deliverImmediately ? 1 : 0,
        bookingId: input.bookingId ?? null,
        partnerOrgId: input.partnerOrgId ?? null,
        scheduledFor,
      },
    });
  } catch (err) {
    const race = await client.notificationLog
      .findUnique({ where: { idempotencyKey: input.idempotencyKey } })
      .catch(() => null);
    if (race) {
      return { log: race, deduplicated: true };
    }
    throw err;
  }

  if (!deliverImmediately) {
    return { log: created, deduplicated: false };
  }

  const delivered = await deliverNotificationLog(created, client, adapter, {
    alreadyClaimed: true,
    now,
  });
  return { log: delivered, deduplicated: false };
}

export interface DeliverNotificationOptions {
  alreadyClaimed?: boolean;
  onlyIfPending?: boolean;
  now?: Date;
}

async function deliverNotificationLogInternal(
  log: NotificationLog,
  client: PrismaClient,
  adapter: EmailProviderAdapter,
  options?: DeliverNotificationOptions,
): Promise<{ log: NotificationLog; claimed: boolean }> {
  const now = options?.now ?? new Date();

  if (!options?.alreadyClaimed) {
    const claimed = await client.notificationLog.updateMany({
      where: {
        id: log.id,
        attempts: log.attempts,
        ...(options?.onlyIfPending ? { status: "PENDING" } : {}),
      },
      data: {
        attempts: { increment: 1 },
      },
    });

    if (claimed.count === 0) {
      const current = await client.notificationLog.findUniqueOrThrow({ where: { id: log.id } });
      return { log: current, claimed: false };
    }
  }

  if (isNonRoutableEmail(log.recipientEmail)) {
    const suppressed = await client.notificationLog.update({
      where: { id: log.id },
      data: {
        provider: adapter.provider,
        status: "SUPPRESSED",
        externalMessageId: `suppressed_invalid_${log.id}`,
        lastError: null,
        sentAt: now,
      },
    });
    return { log: suppressed, claimed: true };
  }

  try {
    const result = await adapter.send({
      to: log.recipientEmail,
      subject: log.subject,
      text: log.textBody,
      html: log.htmlBody,
      templateId: log.templateKey,
    });

    const updated = await client.notificationLog.update({
      where: { id: log.id },
      data: {
        provider: result.provider,
        status: result.suppressed ? "SUPPRESSED" : "SENT",
        externalMessageId: result.messageId,
        lastError: null,
        sentAt: now,
      },
    });
    return { log: updated, claimed: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failed = await client.notificationLog.update({
      where: { id: log.id },
      data: {
        provider: adapter.provider,
        status: "FAILED",
        lastError: message.slice(0, 500),
      },
    });
    return { log: failed, claimed: true };
  }
}

export async function deliverNotificationLog(
  log: NotificationLog,
  client: PrismaClient = prisma,
  adapter: EmailProviderAdapter = createEmailAdapter(),
  options?: DeliverNotificationOptions,
): Promise<NotificationLog> {
  const result = await deliverNotificationLogInternal(log, client, adapter, options);
  return result.log;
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
  if (log.status === "SENT") {
    throw new ApiError(409, "CONFLICT", "Deze notificatie is al verzonden.");
  }
  return deliverNotificationLog(log, client, adapter);
}

export interface SweepNotificationsResult {
  reminders24hSent: number;
  reminders2hSent: number;
  reviewInvitesSent: number;
  conflictAlertsSent: number;
  pendingDelivered: number;
}

/**
 * Periodic worker sweep:
 * 1. Sends 24h pre-arrival reminders for CONFIRMED bookings starting in 22h..25h.
 * 2. Sends 2h pre-arrival reminders for CONFIRMED bookings starting in 1h30m..2h30m.
 * 3. Sends post-visit review invites for bookings ended >2h ago (within last 7 days) without a review.
 * 4. Sends calendar/slot conflict alerts for OPEN BookingConflict rows.
 * 5. Delivers any due PENDING NotificationLog rows (`scheduledFor <= now`).
 *
 * Strictly idempotent via unique `idempotencyKey` and atomic claim locks.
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
  const staleClaimCutoff = new Date(now.getTime() - STALE_PENDING_CLAIM_MS);

  const [bookings24h, bookings2h, bookingsForReview, openConflicts, duePending] = await Promise.all(
    [
      client.booking.findMany({
        where: {
          status: "CONFIRMED",
          guestStartUtc: { gte: window24Start, lte: window24End },
          NOT: { customerEmail: { endsWith: ".invalid" } },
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
          NOT: { customerEmail: { endsWith: ".invalid" } },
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
          NOT: { customerEmail: { endsWith: ".invalid" } },
        },
        include: {
          location: { select: { name: true, city: true, slug: true } },
          suite: { select: { name: true } },
          customer: { select: { locale: true } },
        },
      }),
      client.bookingConflict.findMany({
        where: { status: "OPEN" },
        include: {
          suite: {
            include: {
              location: {
                include: {
                  partnerOrg: {
                    include: {
                      members: {
                        where: { role: "OWNER" },
                        orderBy: { createdAt: "asc" },
                        include: { user: { select: { email: true, name: true, locale: true } } },
                        take: 1,
                      },
                    },
                  },
                },
              },
            },
          },
          booking: { select: { id: true, bookingNumber: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
      client.notificationLog.findMany({
        where: {
          status: "PENDING",
          scheduledFor: { lte: now },
          OR: [{ attempts: 0 }, { updatedAt: { lte: staleClaimCutoff } }],
        },
        orderBy: { scheduledFor: "asc" },
        take: 100,
      }),
    ],
  );

  const buildNotificationUrl = (locale: string, path: string): string => {
    const normalized = normalizeNotificationLocale(locale);
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return normalized === "nl" ? `${appUrl}${cleanPath}` : `${appUrl}/${normalized}${cleanPath}`;
  };

  let reminders24hSent = 0;
  for (const b of bookings24h) {
    try {
      const guestLocale = normalizeNotificationLocale(b.customer?.locale);
      const res = await sendTransactionalNotification({
        idempotencyKey: `reminder-24h:${b.id}`,
        templateKey: "BOOKING_REMINDER_24H",
        locale: guestLocale,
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
          actionUrl: buildNotificationUrl(guestLocale, "/account"),
        },
        now,
        client,
        adapter,
      });
      if (!res.deduplicated && res.log.status !== "FAILED") reminders24hSent += 1;
    } catch (error) {
      console.error("[notifications] failed to process 24h reminder", { bookingId: b.id, error });
    }
  }

  let reminders2hSent = 0;
  for (const b of bookings2h) {
    try {
      const guestLocale = normalizeNotificationLocale(b.customer?.locale);
      const res = await sendTransactionalNotification({
        idempotencyKey: `reminder-2h:${b.id}`,
        templateKey: "BOOKING_REMINDER_2H",
        locale: guestLocale,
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
        now,
        client,
        adapter,
      });
      if (!res.deduplicated && res.log.status !== "FAILED") reminders2hSent += 1;
    } catch (error) {
      console.error("[notifications] failed to process 2h reminder", { bookingId: b.id, error });
    }
  }

  let reviewInvitesSent = 0;
  for (const b of bookingsForReview) {
    try {
      const guestLocale = normalizeNotificationLocale(b.customer?.locale);
      const res = await sendTransactionalNotification({
        idempotencyKey: `review-invite:${b.id}`,
        templateKey: "REVIEW_INVITE",
        locale: guestLocale,
        recipientEmail: b.customerEmail,
        recipientName: b.customerName,
        bookingId: b.id,
        partnerOrgId: b.partnerOrgId,
        payload: {
          bookingNumber: b.bookingNumber,
          locationName: b.location.name,
          suiteName: b.suite.name,
          actionUrl: buildNotificationUrl(guestLocale, "/account"),
        },
        now,
        client,
        adapter,
      });
      if (!res.deduplicated && res.log.status !== "FAILED") reviewInvitesSent += 1;
    } catch (error) {
      console.error("[notifications] failed to process review invite", { bookingId: b.id, error });
    }
  }

  let conflictAlertsSent = 0;
  for (const conflict of openConflicts) {
    const partnerOrg = conflict.suite.location.partnerOrg;
    const owner = partnerOrg.members[0]?.user ?? null;
    if (!owner?.email || isNonRoutableEmail(owner.email)) {
      continue;
    }
    try {
      const partnerLocale = normalizeNotificationLocale(owner.locale);
      const res = await sendTransactionalNotification({
        idempotencyKey: `conflict-alert:${conflict.id}`,
        templateKey: "CONFLICT_ALERT",
        locale: partnerLocale,
        recipientEmail: owner.email,
        recipientName: owner.name ?? partnerOrg.tradeName,
        bookingId: conflict.booking?.id ?? null,
        partnerOrgId: partnerOrg.id,
        payload: {
          bookingNumber: conflict.booking?.bookingNumber ?? "-",
          locationName: conflict.suite.location.name,
          suiteName: conflict.suite.name,
          conflictSummary: conflict.summary,
          actionUrl: buildNotificationUrl(partnerLocale, "/partner/kalender"),
        },
        now,
        client,
        adapter,
      });
      if (!res.deduplicated && res.log.status !== "FAILED") conflictAlertsSent += 1;
    } catch (error) {
      console.error("[notifications] failed to process conflict alert", {
        conflictId: conflict.id,
        error,
      });
    }
  }

  let pendingDelivered = 0;
  for (const item of duePending) {
    try {
      const { log: delivered, claimed } = await deliverNotificationLogInternal(
        item,
        client,
        adapter,
        {
          onlyIfPending: true,
          now,
        },
      );
      if (claimed && (delivered.status === "SENT" || delivered.status === "SUPPRESSED")) {
        pendingDelivered += 1;
      }
    } catch (error) {
      console.error("[notifications] failed to deliver pending notification", {
        notificationId: item.id,
        error,
      });
    }
  }

  return {
    reminders24hSent,
    reminders2hSent,
    reviewInvitesSent,
    conflictAlertsSent,
    pendingDelivered,
  };
}
