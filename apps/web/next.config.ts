import fs from "node:fs";
import path from "node:path";
import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const rootEnvPath = path.resolve(process.cwd(), "../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(rootEnvPath)) {
  process.loadEnvFile(rootEnvPath);
}

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  transpilePackages: [
    "@privesauna/ui",
    "@privesauna/shared",
    "@privesauna/db",
    "@privesauna/booking-engine",
    "@privesauna/calendar-sync",
    "@privesauna/payments",
    "@privesauna/notifications",
  ],
};

export default withNextIntl(nextConfig);
