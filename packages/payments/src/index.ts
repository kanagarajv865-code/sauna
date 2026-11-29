/**
 * @privesauna/payments: Mollie provider (or deterministic stub), payment and refund
 * flows, commission ledger, payouts, and Dutch invoice generation.
 */
export * from "./provider";
export * from "./stub-provider";
export * from "./mollie-provider";
export * from "./ledger";
export * from "./finance";
export * from "./invoice-pdf";
export * from "./storage";

import { ApiError, type AppEnv } from "@privesauna/shared";

/**
 * Object storage adapter contract (local filesystem vs Cloudflare R2 EU).
 */
export interface ObjectStorageAdapter {
  readonly provider: "local" | "r2";
  getPublicUrl(key: string): string;
}

export function createStorageAdapter(
  env: Pick<AppEnv, "STORAGE_PROVIDER" | "LOCAL_STORAGE_DIR" | "R2_PUBLIC_BASE_URL">,
): ObjectStorageAdapter {
  if (env.STORAGE_PROVIDER === "local") {
    return {
      provider: "local",
      getPublicUrl: (key: string) => `/api/v1/local-storage/${encodeURIComponent(key)}`,
    };
  }
  const baseUrl = env.R2_PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (!baseUrl) {
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "R2_PUBLIC_BASE_URL is required when STORAGE_PROVIDER=r2.",
    );
  }
  return {
    provider: "r2",
    getPublicUrl: (key: string) => `${baseUrl}/${key.replace(/^\//, "")}`,
  };
}
