/**
 * Resolve ffmpeg/ffprobe binaries.
 * Prefer env overrides, then @ffmpeg-installer / @ffprobe-installer (works on
 * Vercel Linux), then PATH names.
 */
export function resolveFfmpegPath(): string {
  if (process.env.FFMPEG_PATH?.trim()) return process.env.FFMPEG_PATH.trim();
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const installer = require("@ffmpeg-installer/ffmpeg") as { path?: string };
    if (installer?.path) return installer.path;
  } catch {
    // optional dependency path
  }
  return "ffmpeg";
}

export function resolveFfprobePath(): string {
  if (process.env.FFPROBE_PATH?.trim()) return process.env.FFPROBE_PATH.trim();
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const installer = require("@ffprobe-installer/ffprobe") as { path?: string };
    if (installer?.path) return installer.path;
  } catch {
    // optional dependency path
  }
  return "ffprobe";
}
