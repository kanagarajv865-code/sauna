import fs from "node:fs/promises";
import path from "node:path";
import { ApiError, type AppEnv } from "@privesauna/shared";

export interface ObjectStorageWriter {
  readonly provider: "local" | "r2";
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
}

const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/;

export function assertSafeObjectKey(key: string): void {
  if (!SAFE_KEY.test(key) || key.includes("..")) {
    throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige opslagsleutel.");
  }
}

export class LocalObjectStorage implements ObjectStorageWriter {
  public readonly provider = "local" as const;

  constructor(private readonly rootDir: string) {}

  async putObject(key: string, body: Uint8Array): Promise<void> {
    assertSafeObjectKey(key);
    const target = path.resolve(this.rootDir, key);
    if (!target.startsWith(path.resolve(this.rootDir) + path.sep)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige opslagsleutel.");
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, body);
  }
}

export function createObjectStorageWriter(
  env: Pick<AppEnv, "STORAGE_PROVIDER" | "LOCAL_STORAGE_DIR">,
): ObjectStorageWriter {
  if (env.STORAGE_PROVIDER === "local") {
    return new LocalObjectStorage(env.LOCAL_STORAGE_DIR);
  }
  throw new ApiError(
    501,
    "NOT_IMPLEMENTED",
    "Cloudflare R2-opslag is nog niet geimplementeerd; gebruik STORAGE_PROVIDER=local.",
  );
}
