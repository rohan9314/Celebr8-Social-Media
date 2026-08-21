import { describe, expect, it } from "vitest";
import fs from "fs/promises";
import path from "path";
import {
  buildLocalMediaUrl,
  saveMediaBuffer,
  readMediaAssetBytes,
  isBlobStorageEnabled,
} from "@/lib/media/storage";
import {
  resolveFfmpegPath,
  resolveFfprobePath,
} from "@/lib/media/ffmpegPaths";
import { shouldRenderSlideshow } from "@/lib/media/requiredMedium";

describe("media storage", () => {
  it("persists bytes locally and returns a durable publicUrl shape", async () => {
    expect(isBlobStorageEnabled()).toBe(false);
    const buf = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); // PNG magic
    const saved = await saveMediaBuffer({
      initiativeId: "test-init",
      contentBriefId: "test-brief",
      filename: "unit-test.png",
      buffer: buf,
      mimeType: "image/png",
    });
    expect(saved.publicUrl).toBe(buildLocalMediaUrl(saved.storageKey));
    expect(saved.publicUrl).toMatch(/^\/api\/media\//);
    expect(saved.fileSizeBytes).toBe(buf.byteLength);

    const roundTrip = await readMediaAssetBytes({
      storageKey: saved.storageKey,
      publicUrl: saved.publicUrl,
    });
    expect(roundTrip.equals(buf)).toBe(true);

    const abs = path.join(
      process.cwd(),
      "data",
      "media",
      saved.storageKey,
    );
    await fs.unlink(abs).catch(() => undefined);
  });
});

describe("ffmpeg path resolution", () => {
  it("resolves ffmpeg and ffprobe binaries", () => {
    const ffmpeg = resolveFfmpegPath();
    const ffprobe = resolveFfprobePath();
    expect(ffmpeg.length).toBeGreaterThan(0);
    expect(ffprobe.length).toBeGreaterThan(0);
  });
});

describe("medium → video contract", () => {
  it("still_image and carousel do not stitch; slideshow_video does", () => {
    expect(shouldRenderSlideshow({ requiredMedium: "still_image" })).toBe(
      false,
    );
    expect(shouldRenderSlideshow({ requiredMedium: "carousel" })).toBe(false);
    expect(
      shouldRenderSlideshow({ requiredMedium: "slideshow_video" }),
    ).toBe(true);
  });
});
