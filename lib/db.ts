import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function resolveConnectionString(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. For local/dev use a PostgreSQL URL (see docs/DATABASE.md). For Vercel, set DATABASE_URL to your Neon/Vercel Postgres connection string.",
    );
  }
  if (url.startsWith("file:") || url.includes("mode=memory")) {
    const onVercel = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV);
    throw new Error(
      onVercel
        ? "SQLite file DATABASE_URL is not supported on Vercel. Set DATABASE_URL to a persistent PostgreSQL connection string (Neon or Vercel Postgres)."
        : "This app now requires PostgreSQL. Replace file: DATABASE_URL with a postgres:// or postgresql:// URL. Your old prisma/dev.db was not deleted.",
    );
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error(
      `DATABASE_URL must be a PostgreSQL connection string (postgres:// or postgresql://). Got: ${url.slice(0, 32)}…`,
    );
  }
  return url;
}

function createClient(): PrismaClient {
  const connectionString = resolveConnectionString();
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

function getClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createClient();
  }
  return globalForPrisma.prisma;
}

/** Lazy Prisma client — resolves DATABASE_URL on first use. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
