import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Migrations prefer DIRECT_URL (non-pooled) when present — required for
 * Neon/Supabase pooled serverless URLs. Runtime app code uses DATABASE_URL.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DIRECT_URL"] ?? process.env["DATABASE_URL"],
  },
});
