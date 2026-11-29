export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "TENANT_ISOLATION_VIOLATION"
  | "MFA_REQUIRED"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "PAYLOAD_TOO_LARGE"
  | "CONFLICT"
  | "SLOT_UNAVAILABLE"
  | "HOLD_EXPIRED"
  | "INVALID_STATE_TRANSITION"
  | "CALENDAR_UNAVAILABLE"
  | "CALENDAR_NOT_FOUND"
  | "SUITE_INACTIVE"
  | "ENCRYPTION_CONFIG_ERROR"
  | "VAULT_DECRYPT_FAILED"
  | "INVALID_OAUTH_STATE"
  | "EXPIRED_OAUTH_STATE"
  | "INVALID_ICAL_URL"
  | "SSRF_PROTOCOL_REJECTED"
  | "SSRF_CREDENTIALS_REJECTED"
  | "SSRF_PORT_REJECTED"
  | "SSRF_HOST_REJECTED"
  | "SSRF_PRIVATE_IP_REJECTED"
  | "ICAL_DNS_RESOLUTION_FAILED"
  | "ICAL_FETCH_TIMEOUT"
  | "ICAL_INVALID_REDIRECT"
  | "ICAL_TOO_MANY_REDIRECTS"
  | "ICAL_PAYLOAD_TOO_LARGE"
  | "ICAL_UNSUPPORTED_ENCODING"
  | "INVALID_WEBHOOK"
  | "PROVIDER_CONFIG_ERROR"
  | "PAYMENT_PROVIDER_ERROR"
  | "RATE_LIMITED"
  | "NOT_IMPLEMENTED"
  | "INTERNAL_ERROR";

export interface ApiErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
}

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function toErrorEnvelope(error: unknown, requestId: string): {
  statusCode: number;
  body: ApiErrorEnvelope;
} {
  if (error instanceof ApiError) {
    const errPayload: ApiErrorEnvelope["error"] = {
      code: error.code,
      message: error.message,
      requestId,
    };
    if (error.details !== undefined) {
      errPayload.details = error.details;
    }
    return {
      statusCode: error.statusCode,
      body: { error: errPayload },
    };
  }

  return {
    statusCode: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "Er is een onverwachte fout opgetreden.",
        requestId,
      },
    },
  };
}
