import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __privesaunaPrisma?: PrismaClient;
};

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  if (databaseUrl) {
    return new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    });
  }
  return new PrismaClient();
}

export const prisma: PrismaClient =
  globalForPrisma.__privesaunaPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__privesaunaPrisma = prisma;
}

export interface DatabaseHealthResult {
  connected: boolean;
  extensions: {
    btree_gist: boolean;
    postgis: boolean;
  };
  error?: string;
}

export async function checkDatabaseHealth(
  client: PrismaClient = prisma,
): Promise<DatabaseHealthResult> {
  try {
    const rows = await client.$queryRaw<Array<{ extname: string }>>`
      SELECT extname FROM pg_extension WHERE extname IN ('btree_gist', 'postgis')
    `;
    const installed = new Set(rows.map((row) => row.extname));
    return {
      connected: true,
      extensions: {
        btree_gist: installed.has("btree_gist"),
        postgis: installed.has("postgis"),
      },
    };
  } catch (err) {
    return {
      connected: false,
      extensions: {
        btree_gist: false,
        postgis: false,
      },
      error: err instanceof Error ? err.message : "Database health check failed",
    };
  }
}
