import fs from "node:fs";
import path from "node:path";
import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";
import {
  buildApiContentSecurityPolicy,
  buildApiNoStoreHeaders,
  buildSecurityHeaders,
  buildUploadSecurityHeaders,
  resolveSecurityHeaderOptionsFromEnv,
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
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1440],
    imageSizes: [160, 256, 384, 480, 640],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  experimental: {
    optimizePackageImports: ["@privesauna/ui", "next-intl"],
  },
  webpack(config) {
    config.module.rules.push({
      test: /\.woff2$/i,
      issuer: /\.[jt]sx?$/,
      type: "asset/resource",
      generator: {
        filename: "static/media/[name].[hash:8][ext]",
        publicPath: "/_next/",
      },
    });
    return config;
  },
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
    const securityOptions = resolveSecurityHeaderOptionsFromEnv(process.env);
    const nonHtmlCsp = [{ key: "Content-Security-Policy", value: buildApiContentSecurityPolicy() }];
    return [
      {
        source: "/(.*)",
        // Page routes receive a per-request cryptographic nonce CSP and runtime
        // HSTS decision from src/middleware.ts so the same build stays safe in
        // HTTPS production and never breaks HTTP localhost / DEMO_MODE.
        headers: buildSecurityHeaders({
          ...securityOptions,
          includeCsp: false,
          includeHsts: false,
        }),
      },
      {
        source: "/api/(.*)",
        headers: buildApiNoStoreHeaders(),
      },
      {
        source: "/uploads/(.*)",
        headers: buildUploadSecurityHeaders(),
      },
      {
        source: "/robots.txt",
        headers: nonHtmlCsp,
      },
      {
        source: "/sitemap.xml",
        headers: nonHtmlCsp,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
