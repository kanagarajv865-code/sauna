import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

const rootEnvPath = path.resolve(process.cwd(), ".env");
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

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "apps/web/src"),
      "@privesauna/shared": path.resolve(process.cwd(), "packages/shared/src/index.ts"),
      "@privesauna/db": path.resolve(process.cwd(), "packages/db/src/index.ts"),
      "@privesauna/ui": path.resolve(process.cwd(), "packages/ui/src/index.ts"),
      "@privesauna/booking-engine": path.resolve(
        process.cwd(),
        "packages/booking-engine/src/index.ts",
      ),
      "@privesauna/calendar-sync": path.resolve(
        process.cwd(),
        "packages/calendar-sync/src/index.ts",
      ),
      "@privesauna/payments": path.resolve(
        process.cwd(),
        "packages/payments/src/index.ts",
      ),
      "@privesauna/notifications": path.resolve(
        process.cwd(),
        "packages/notifications/src/index.ts",
      ),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
