/**
 * Ensure tests use PostgreSQL (Docker Compose default) unless overridden.
 * Must run before lib/db is first used.
 */
process.env.DATABASE_URL =
  process.env.DATABASE_URL &&
  !process.env.DATABASE_URL.startsWith("file:")
    ? process.env.DATABASE_URL
    : "postgresql://celebr8:celebr8@localhost:5432/celebr8?schema=public";
