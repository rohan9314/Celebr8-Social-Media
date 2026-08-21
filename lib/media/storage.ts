import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";

const MEDIA_ROOT = path.join(process.cwd(), "data", "media");

export async function ensureMediaRoot(): Promise<void> {
  await fs.mkdir(MEDIA_ROOT, { recursive: true });
}

export function mediaAbsolutePath(storageKey: string): string {
  const resolved = path.resolve(MEDIA_ROOT, storageKey);
  if (!resolved.startsWith(path.resolve(MEDIA_ROOT))) {
    throw new Error("Invalid storage key");
  }
  return resolved;
}

export async function saveMediaBuffer(input: {
  initiativeId: string;
  contentBriefId: string;
  filename: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<{ storageKey: string; checksum: string; fileSizeBytes: number }> {
  await ensureMediaRoot();
  const dir = path.join(input.initiativeId, input.contentBriefId);
  await fs.mkdir(path.join(MEDIA_ROOT, dir), { recursive: true });
  const storageKey = path.join(dir, input.filename);
  const abs = mediaAbsolutePath(storageKey);
  await fs.writeFile(abs, input.buffer);
  const checksum = createHash("sha256").update(input.buffer).digest("hex");
  return {
    storageKey,
    checksum,
    fileSizeBytes: input.buffer.byteLength,
  };
}

export async function readMediaBuffer(storageKey: string): Promise<Buffer> {
  return fs.readFile(mediaAbsolutePath(storageKey));
}

/** Remove all on-disk media for an initiative (best-effort). */
export async function deleteInitiativeMedia(initiativeId: string): Promise<void> {
  if (!initiativeId || initiativeId.includes("..") || initiativeId.includes("/")) {
    throw new Error("Invalid initiative id for media cleanup");
  }
  const root = path.resolve(MEDIA_ROOT);
  const dir = path.resolve(MEDIA_ROOT, initiativeId);
  if (dir !== root && !dir.startsWith(root + path.sep)) {
    throw new Error("Invalid initiative media path");
  }
  await fs.rm(dir, { recursive: true, force: true });
}

/** Short-lived local media path (dev). Production should use cloud signed URLs. */
export function buildLocalMediaUrl(storageKey: string): string {
  const parts = storageKey.split(/[/\\]/).map(encodeURIComponent);
  return `/api/media/${parts.join("/")}`;
}
