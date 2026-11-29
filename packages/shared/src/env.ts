import { z } from "zod";

export const PaymentsProviderSchema = z.enum(["stub", "mollie"]);
export const EmailProviderSchema = z.enum(["console", "postmark", "resend"]);
export const StorageProviderSchema = z.enum(["local", "r2"]);
export const MapsProviderSchema = z.enum(["stub", "maptiler"]);
export const CalendarProviderModeSchema = z.enum(["stub", "live"]);
export const AnalyticsProviderSchema = z.enum(["stub", "ga4", "gtm"]);

export type PaymentsProvider = z.infer<typeof PaymentsProviderSchema>;
export type EmailProvider = z.infer<typeof EmailProviderSchema>;
export type StorageProvider = z.infer<typeof StorageProviderSchema>;
export type MapsProvider = z.infer<typeof MapsProviderSchema>;
export type CalendarProviderMode = z.infer<typeof CalendarProviderModeSchema>;
export type AnalyticsProvider = z.infer<typeof AnalyticsProviderSchema>;

export const DEFAULT_BOOKING_POLICY = {
  holdTtlMins: 12,
  holdMaxTtlMins: 15,
  defaultCleaningBufferMins: 30,
  defaultSlotGranularityMins: 30,
  calendarStalenessThresholdMins: 30,
} as const;

export function isDemoModeEnabled(value: string | boolean | undefined): boolean {
  if (typeof value === "boolean") return value;
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

const DemoModeSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => isDemoModeEnabled(value));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DEMO_MODE: DemoModeSchema,
  REQUIRE_ADMIN_MFA: DemoModeSchema,
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
    .default("local-dev-only-change-me-32-chars-minimum-secret"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://privesauna:privesauna@localhost:5432/privesauna?schema=public"),
  DIRECT_URL: z.string().optional(),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  ENCRYPTION_KEY_BASE64: z.string().optional(),

  PAYMENTS_PROVIDER: PaymentsProviderSchema.default("stub"),
  MOLLIE_API_KEY: z.string().optional(),
  MOLLIE_WEBHOOK_URL: z.string().optional(),

  EMAIL_PROVIDER: EmailProviderSchema.default("console"),
  EMAIL_FROM: z.string().default("EigenSauna <no-reply@eigensauna.local>"),
  POSTMARK_SERVER_TOKEN: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),

  STORAGE_PROVIDER: StorageProviderSchema.default("local"),
  LOCAL_STORAGE_DIR: z.string().default("./.local-storage"),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_BUCKET_NAME: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_PUBLIC_BASE_URL: z.string().optional(),

  MAPS_PROVIDER: MapsProviderSchema.default("stub"),
  NEXT_PUBLIC_MAPTILER_API_KEY: z.string().optional(),

  ANALYTICS_PROVIDER: AnalyticsProviderSchema.default("stub"),
  NEXT_PUBLIC_GA_MEASUREMENT_ID: z.string().optional(),
  NEXT_PUBLIC_GTM_ID: z.string().optional(),

  CALENDAR_PROVIDER_MODE: CalendarProviderModeSchema.default("stub"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),

  BOOKING_HOLD_TTL_MINS: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_BOOKING_POLICY.holdTtlMins),
  BOOKING_HOLD_MAX_TTL_MINS: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_BOOKING_POLICY.holdMaxTtlMins),
  BOOKING_DEFAULT_CLEANING_BUFFER_MINS: z.coerce
    .number()
    .int()
    .nonnegative()
    .default(DEFAULT_BOOKING_POLICY.defaultCleaningBufferMins),
  BOOKING_DEFAULT_SLOT_GRANULARITY_MINS: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_BOOKING_POLICY.defaultSlotGranularityMins),
  CALENDAR_STALENESS_THRESHOLD_MINS: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_BOOKING_POLICY.calendarStalenessThresholdMins),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    normalized[key] = value === "" ? undefined : value;
  }
  const parsed = EnvSchema.parse(normalized);

  if (parsed.DEMO_MODE) {
    return {
      ...parsed,
      PAYMENTS_PROVIDER: "stub",
      MOLLIE_API_KEY: undefined,
      MOLLIE_WEBHOOK_URL: undefined,
      EMAIL_PROVIDER: "console",
      STORAGE_PROVIDER: "local",
      MAPS_PROVIDER: "stub",
      CALENDAR_PROVIDER_MODE: "stub",
      ANALYTICS_PROVIDER: "stub",
    };
  }

  return parsed;
}

export interface SwitchoverStatus {
  environment: AppEnv["NODE_ENV"];
  demoMode: boolean;
  databaseMode: "local" | "remote";
  redisMode: "local" | "remote";
  paymentsProvider: PaymentsProvider;
  emailProvider: EmailProvider;
  storageProvider: StorageProvider;
  mapsProvider: MapsProvider;
  calendarProviderMode: CalendarProviderMode;
  analyticsProvider: AnalyticsProvider;
  bookingPolicy: {
    holdTtlMins: number;
    holdMaxTtlMins: number;
    defaultCleaningBufferMins: number;
    defaultSlotGranularityMins: number;
    calendarStalenessThresholdMins: number;
  };
}

function isLocalUrl(url: string): boolean {
  return (
    url.includes("localhost") ||
    url.includes("127.0.0.1") ||
    url.includes("::1") ||
    url.includes("@postgres:") ||
    url.includes("//redis:")
  );
}

export function getSwitchoverStatus(env: AppEnv = parseEnv()): SwitchoverStatus {
  return {
    environment: env.NODE_ENV,
    demoMode: env.DEMO_MODE,
    databaseMode: isLocalUrl(env.DATABASE_URL) ? "local" : "remote",
    redisMode: isLocalUrl(env.REDIS_URL) ? "local" : "remote",
    paymentsProvider: env.PAYMENTS_PROVIDER,
    emailProvider: env.EMAIL_PROVIDER,
    storageProvider: env.STORAGE_PROVIDER,
    mapsProvider: env.MAPS_PROVIDER,
    calendarProviderMode: env.CALENDAR_PROVIDER_MODE,
    analyticsProvider: env.ANALYTICS_PROVIDER,
    bookingPolicy: {
      holdTtlMins: env.BOOKING_HOLD_TTL_MINS,
      holdMaxTtlMins: env.BOOKING_HOLD_MAX_TTL_MINS,
      defaultCleaningBufferMins: env.BOOKING_DEFAULT_CLEANING_BUFFER_MINS,
      defaultSlotGranularityMins: env.BOOKING_DEFAULT_SLOT_GRANULARITY_MINS,
      calendarStalenessThresholdMins: env.CALENDAR_STALENESS_THRESHOLD_MINS,
    },
  };
}
