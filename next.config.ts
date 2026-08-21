import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Native / driver packages must not be bundled by Next/Turbopack.
  serverExternalPackages: [
    "pg",
    "@prisma/adapter-pg",
    "@prisma/client",
    // Legacy SQLite packages may still be in node_modules; keep externalized.
    "better-sqlite3",
    "@prisma/adapter-better-sqlite3",
    "@ffmpeg-installer/ffmpeg",
    "@ffprobe-installer/ffprobe",
  ],
};

export default nextConfig;
