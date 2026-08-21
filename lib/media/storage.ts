import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import { put } from "@vercel/blob";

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

/** True when Vercel Blob is configured (durable production storage). */
export function isBlobStorageEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function buildLocalMediaUrl(storageKey: string): string {
  const parts = storageKey.split(/[/\\]/).map(encodeURIComponent);
  return `/api/media/${parts.join("/")}`;
}

/**
 * Persist media bytes. Prefers Vercel Blob when BLOB_READ_WRITE_TOKEN is set
 * (required for durable assets on Vercel). Falls back to local data/media for
 * local Docker/dev.
 */
export async function saveMediaBuffer(input: {
  initiativeId: string;
  contentBriefId: string;
  filename: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<{
  storageKey: string;
  checksum: string;
  fileSizeBytes: number;
  publicUrl: string;
}> {
  const checksum = createHash("sha256").update(input.buffer).digest("hex");
  const storageKey = path.join(
    input.initiativeId,
    input.contentBriefId,
    input.filename,
  );

  if (isBlobStorageEnabled()) {
    const blobPath = storageKey.split(/[/\\]/).join("/");
    const blob = await put(blobPath, input.buffer, {
      access: "public",
      contentType: input.mimeType,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return {
      storageKey: blobPath,
      checksum,
      fileSizeBytes: input.buffer.byteLength,
      publicUrl: blob.url,
    };
  }

  await ensureMediaRoot();
  const dir = path.join(input.initiativeId, input.contentBriefId);
  await fs.mkdir(path.join(MEDIA_ROOT, dir), { recursive: true });
  const abs = mediaAbsolutePath(storageKey);
  await fs.writeFile(abs, input.buffer);
  return {
    storageKey,
    checksum,
    fileSizeBytes: input.buffer.byteLength,
    publicUrl: buildLocalMediaUrl(storageKey),
  };
}

export async function readMediaBuffer(storageKey: string): Promise<Buffer> {
  // Blob keys are served via publicUrl; local reads use the filesystem.
  if (isBlobStorageEnabled() && /^https?:\/\//i.test(storageKey)) {
    const res = await fetch(storageKey);
    if (!res.ok) throw new Error(`Failed to fetch blob media (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
  return fs.readFile(mediaAbsolutePath(storageKey));
}

/**
 * Resolve bytes for a media asset — local file or remote publicUrl (Blob).
 */
export async function readMediaAssetBytes(asset: {
  storageKey: string;
  publicUrl?: string | null;
}): Promise<Buffer> {
  if (asset.publicUrl && /^https?:\/\//i.test(asset.publicUrl)) {
    const res = await fetch(asset.publicUrl);
    if (!res.ok) {
      throw new Error(
        `Failed to download media from publicUrl (${res.status})`,
      );
    }
    return Buffer.from(await res.arrayBuffer());
  }
  return readMediaBuffer(asset.storageKey);
}

/** Materialize a local temp file for FFmpeg (downloads from Blob if needed). */
export async function materializeLocalMediaFile(input: {
  storageKey: string;
  publicUrl?: string | null;
  tmpDir: string;
  filename: string;
}): Promise<string> {
  const out = path.join(input.tmpDir, input.filename);
  const buf = await readMediaAssetBytes({
    storageKey: input.storageKey,
    publicUrl: input.publicUrl,
  });
  await fs.writeFile(out, buf);
  return out;
}

/** Remove all on-disk media for an initiative (best-effort; local only). */
export async function deleteInitiativeMedia(initiativeId: string): Promise<void> {
  if (!initiativeId || initiativeId.includes("..") || initiativeId.includes("/")) {
    throw new Error("Invalid initiative id for media cleanup");
  }
  if (isBlobStorageEnabled()) return;
  const root = path.resolve(MEDIA_ROOT);
  const dir = path.resolve(MEDIA_ROOT, initiativeId);
  if (dir !== root && !dir.startsWith(root + path.sep)) {
    throw new Error("Invalid initiative media path");
  }
  await fs.rm(dir, { recursive: true, force: true });
}
