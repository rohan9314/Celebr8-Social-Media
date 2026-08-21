import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/lib/generated/prisma";
import path from "path";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function resolveDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL ?? "file:./prisma/dev.db";
  if (!raw.startsWith("file:")) {
    return `file:${path.resolve(process.cwd(), raw)}`;
  }
  const withoutScheme = raw.slice("file:".length);
  if (withoutScheme.startsWith("./") || withoutScheme.startsWith("../")) {
    return `file:${path.resolve(process.cwd(), withoutScheme)}`;
  }
  return raw;
}

function createClient(): PrismaClient {
  const url = resolveDatabaseUrl();
  const adapter = new PrismaBetterSqlite3({ url });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
