import fs from "node:fs";
import path from "node:path";
import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";
import {
  buildApiNoStoreHeaders,
  buildSecurityHeaders,
  buildUploadResponseHeaders,
} from "@privesauna/shared";

const rootEnvPath = path.resolve(process.cwd(), "../../.env");
if (fs.existsSync(rootEnvPath)) {
  process.loadEnvFile(rootEnvPath);
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("\uFEFF")) {
      const cleanKey = key.slice(1);
      if (cleanKey && process.env[cleanKey] === undefined) {
        process.env[cleanKey] = process.env[key];
      }
      delete process.env[key];
    }
  }
}

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: [
    "@privesauna/ui",
    "@privesauna/shared",
    "@privesauna/db",
    "@privesauna/booking-engine",
    "@privesauna/calendar-sync",
    "@privesauna/payments",
    "@privesauna/notifications",
  ],
  async headers() {
    const isDemoMode =
      process.env.DEMO_MODE === "true" || process.env.DEMO_MODE === "1";
    const isProduction = process.env.NODE_ENV === "production" && !isDemoMode;
    const allowDevEval = process.env.NODE_ENV !== "production";
    return [
      {
        source: "/(.*)",
        headers: buildSecurityHeaders({ isProduction, allowDevEval }),
      },
      {
        source: "/api/(.*)",
        headers: buildApiNoStoreHeaders(),
      },
      {
        source: "/uploads/(.*)",
        headers: buildUploadResponseHeaders(),
      },
    ];
  },
};

export default withNextIntl(nextConfig);
