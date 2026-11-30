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
    alias: [
      {
        find: "@privesauna/shared/money",
        replacement: path.resolve(process.cwd(), "packages/shared/src/money.ts"),
      },
      {
        find: "@privesauna/shared/format",
        replacement: path.resolve(process.cwd(), "packages/shared/src/format.ts"),
      },
      {
        find: "@privesauna/shared/media-url",
        replacement: path.resolve(process.cwd(), "packages/shared/src/media-url.ts"),
      },
      {
        find: "@privesauna/shared",
        replacement: path.resolve(process.cwd(), "packages/shared/src/index.ts"),
      },
      {
        find: "@privesauna/db",
        replacement: path.resolve(process.cwd(), "packages/db/src/index.ts"),
      },
      {
        find: "@privesauna/ui",
        replacement: path.resolve(process.cwd(), "packages/ui/src/index.ts"),
      },
      {
        find: "@privesauna/booking-engine",
        replacement: path.resolve(process.cwd(), "packages/booking-engine/src/index.ts"),
      },
      {
        find: "@privesauna/calendar-sync",
        replacement: path.resolve(process.cwd(), "packages/calendar-sync/src/index.ts"),
      },
      {
        find: "@privesauna/payments",
        replacement: path.resolve(process.cwd(), "packages/payments/src/index.ts"),
      },
      {
        find: "@privesauna/notifications",
        replacement: path.resolve(process.cwd(), "packages/notifications/src/index.ts"),
      },
      {
        find: "@",
        replacement: path.resolve(process.cwd(), "apps/web/src"),
      },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
