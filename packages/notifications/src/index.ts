import { ApiError, type AppEnv } from "@privesauna/shared";

/**
 * Phase 2 Foundation Skeleton for @privesauna/notifications.
 * Local development uses ConsoleEmailAdapter so no real customer emails are ever sent.
 * Phase 8 wires Dutch React Email templates to Postmark or Resend via EMAIL_PROVIDER.
 */
export interface TransactionalEmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  templateId?: string;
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

  async send(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    this.sent.push(message);
    return {
      provider: "console",
      messageId: `console_${Date.now()}_${this.sent.length}`,
      suppressed: true,
    };
  }

  getOutbox(): readonly TransactionalEmailMessage[] {
    return this.sent;
  }
}

export function createEmailAdapter(
  env: Pick<AppEnv, "EMAIL_PROVIDER" | "POSTMARK_SERVER_TOKEN" | "RESEND_API_KEY">,
): EmailProviderAdapter {
  if (env.EMAIL_PROVIDER === "console") {
    return new ConsoleEmailAdapter();
  }
  if (env.EMAIL_PROVIDER === "postmark" && !env.POSTMARK_SERVER_TOKEN) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "POSTMARK_SERVER_TOKEN is required when EMAIL_PROVIDER=postmark.",
    );
  }
  if (env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "RESEND_API_KEY is required when EMAIL_PROVIDER=resend.",
    );
  }
  throw new ApiError(
    501,
    "NOT_IMPLEMENTED",
    `Live ${env.EMAIL_PROVIDER} email delivery is scheduled for Phase 8.`,
  );
}
