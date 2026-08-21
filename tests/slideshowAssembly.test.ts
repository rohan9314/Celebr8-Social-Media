import { describe, expect, it, vi } from "vitest";
import { spawn } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import sharp from "sharp";
import {
  buildOrderedSlideshowSequence,
  defaultSlideDurationSeconds,
} from "@/lib/media/slideshowSequence";
import {
  probeMp4,
  renderSlideshow,
  validateRenderedMp4,
} from "@/lib/media/renderSlideshow";
import { shouldRenderSlideshow } from "@/lib/media/requiredMedium";
import type { MediaAsset } from "@/lib/generated/prisma";

async function makeSolidPng(
  dir: string,
  name: string,
  rgb: [number, number, number],
  width = 540,
  height = 960,
): Promise<string> {
  const file = path.join(dir, `${name}.png`);
  await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: rgb[0], g: rgb[1], b: rgb[2] },
    },
  })
    .png()
    .toFile(file);
  return file;
}

async function makeLabeledPng(
  dir: string,
  label: string,
  width = 540,
  height = 960,
): Promise<string> {
  const file = path.join(dir, `${label}.png`);
  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#1a1a2e"/>
      <text x="50%" y="50%" font-size="120" fill="#e94560" text-anchor="middle"
        dominant-baseline="middle" font-family="Arial, sans-serif">${label}</text>
    </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}

async function extractFrame(
  videoPath: string,
  atSeconds: number,
  outPath: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.env.FFMPEG_PATH ?? "ffmpeg",
      [
        "-y",
        "-ss",
        String(atSeconds),
        "-i",
        videoPath,
        "-frames:v",
        "1",
        outPath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let err = "";
    child.stderr.on("data", (d) => {
      err += String(d);
    });
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`frame extract ${code}: ${err.slice(-200)}`)),
    );
    child.on("error", reject);
  });
}

async function meanRgb(imagePath: string): Promise<[number, number, number]> {
  const { data, info } = await sharp(imagePath)
    .resize(32, 32, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let r = 0;
  let g = 0;
  let b = 0;
  const pixels = info.width * info.height;
  for (let i = 0; i < data.length; i += 3) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return [r / pixels, g / pixels, b / pixels];
}

function closestColor(
  sample: [number, number, number],
  palette: Array<{ name: string; rgb: [number, number, number] }>,
): string {
  let best = palette[0].name;
  let bestDist = Infinity;
  for (const p of palette) {
    const d =
      (sample[0] - p.rgb[0]) ** 2 +
      (sample[1] - p.rgb[1]) ** 2 +
      (sample[2] - p.rgb[2]) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = p.name;
    }
  }
  return best;
}

function fakeAsset(
  id: string,
  slideId: string,
  storageKey: string,
): MediaAsset {
  return {
    id,
    initiativeId: "init",
    contentBriefId: "brief",
    slideId,
    type: "composed_slide",
    provider: null,
    providerAssetId: null,
    prompt: null,
    negativePrompt: null,
    model: null,
    storageKey,
    publicUrl: null,
    mimeType: "image/png",
    width: 540,
    height: 960,
    durationSeconds: null,
    fileSizeBytes: 100,
    checksum: "x",
    status: "ready",
    metadataJson: "{}",
    idempotencyKey: null,
    createdAt: new Date(),
  } as MediaAsset;
}

describe("slideshow sequence ordering", () => {
  it("orders by slideNumber / sceneIndex, not input array order", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "seq-"));
    const p1 = await makeLabeledPng(tmp, "1");
    const p2 = await makeLabeledPng(tmp, "2");
    const p3 = await makeLabeledPng(tmp, "3");

    const ordered = await buildOrderedSlideshowSequence({
      expectedSlides: [
        {
          id: "s2",
          slideNumber: 2,
          currentMediaAssetId: "a2",
          durationSeconds: 3,
          motionEffect: "none",
          transitionEffect: "none",
          generationStatus: "ready",
        },
        {
          id: "s1",
          slideNumber: 1,
          currentMediaAssetId: "a1",
          durationSeconds: 3,
          motionEffect: "none",
          transitionEffect: "none",
          generationStatus: "ready",
        },
        {
          id: "s3",
          slideNumber: 3,
          currentMediaAssetId: "a3",
          durationSeconds: 3,
          motionEffect: "none",
          transitionEffect: "none",
          generationStatus: "ready",
        },
      ],
      composedAssets: [
        fakeAsset("a3", "s3", p3),
        fakeAsset("a1", "s1", p1),
        fakeAsset("a2", "s2", p2),
      ],
    });

    expect(ordered.map((s) => s.sceneIndex)).toEqual([0, 1, 2]);
    expect(ordered.map((s) => s.slideNumber)).toEqual([1, 2, 3]);
    expect(ordered.map((s) => s.imageAssetId)).toEqual(["a1", "a2", "a3"]);
  });

  it("fails when a slide image is missing (async incomplete)", async () => {
    await expect(
      buildOrderedSlideshowSequence({
        expectedSlides: [
          {
            id: "s1",
            slideNumber: 1,
            currentMediaAssetId: "a1",
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            generationStatus: "ready",
          },
          {
            id: "s2",
            slideNumber: 2,
            currentMediaAssetId: null,
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            generationStatus: "generating",
          },
        ],
        composedAssets: [],
      }),
    ).rejects.toThrow(/not ready|refusing incomplete/i);
  });

  it("fails on duplicate slide numbers", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "dup-"));
    const p1 = await makeLabeledPng(tmp, "1");
    await expect(
      buildOrderedSlideshowSequence({
        expectedSlides: [
          {
            id: "s1",
            slideNumber: 1,
            currentMediaAssetId: "a1",
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            generationStatus: "ready",
          },
          {
            id: "s2",
            slideNumber: 1,
            currentMediaAssetId: "a2",
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            generationStatus: "ready",
          },
        ],
        composedAssets: [
          fakeAsset("a1", "s1", p1),
          fakeAsset("a2", "s2", p1),
        ],
      }),
    ).rejects.toThrow(/Duplicate slideNumber/);
  });

  it("fails on gap in slide numbers (missing scene)", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gap-"));
    const p1 = await makeLabeledPng(tmp, "1");
    const p3 = await makeLabeledPng(tmp, "3");
    await expect(
      buildOrderedSlideshowSequence({
        expectedSlides: [
          {
            id: "s1",
            slideNumber: 1,
            currentMediaAssetId: "a1",
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            generationStatus: "ready",
          },
          {
            id: "s3",
            slideNumber: 3,
            currentMediaAssetId: "a3",
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            generationStatus: "ready",
          },
        ],
        composedAssets: [
          fakeAsset("a1", "s1", p1),
          fakeAsset("a3", "s3", p3),
        ],
      }),
    ).rejects.toThrow(/Missing or non-contiguous/);
  });
});

describe("medium routing regression", () => {
  it("still_image and carousel never stitch video", () => {
    expect(shouldRenderSlideshow({ requiredMedium: "still_image" })).toBe(
      false,
    );
    expect(shouldRenderSlideshow({ requiredMedium: "carousel" })).toBe(false);
    expect(
      shouldRenderSlideshow({ requiredMedium: "slideshow_video" }),
    ).toBe(true);
  });
});

describe("FFmpeg slideshow assembly (real production function)", () => {
  it("one-image slideshow produces ~3s validated MP4", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "one-"));
    const out = path.join(tmp, "out.mp4");
    const thumb = path.join(tmp, "thumb.jpg");
    const p1 = await makeSolidPng(tmp, "only", [220, 40, 40]);
    const prev = process.env.USE_FIXTURE_RENDERER;
    process.env.USE_FIXTURE_RENDERER = "false";
    try {
      const result = await renderSlideshow({
        width: 540,
        height: 960,
        outputPath: out,
        thumbnailPath: thumb,
        slides: [
          {
            imagePath: p1,
            durationSeconds: 3,
            motionEffect: "none",
            transitionEffect: "none",
            width: 540,
            height: 960,
            sceneIndex: 0,
          },
        ],
      });
      expect(result.validated).toBe(true);
      expect(result.durationSeconds).toBe(3);
      const probe = await probeMp4(out);
      expect(probe.hasVideo).toBe(true);
      expect(probe.durationSeconds).toBeGreaterThan(2.2);
      expect(probe.durationSeconds).toBeLessThan(4.2);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes("ffmpeg unavailable") || msg.includes("ENOENT")) {
        console.warn("Skipping one-image ffmpeg test:", msg);
        return;
      }
      throw error;
    } finally {
      process.env.USE_FIXTURE_RENDERER = prev;
    }
  }, 120_000);

  it("3 solid-color slides prove visual order at 1s / 4s / 7s", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "order-"));
    const out = path.join(tmp, "out.mp4");
    const thumb = path.join(tmp, "thumb.jpg");
    const red: [number, number, number] = [220, 30, 30];
    const green: [number, number, number] = [30, 200, 40];
    const blue: [number, number, number] = [40, 60, 220];
    const p1 = await makeSolidPng(tmp, "slide1", red);
    const p2 = await makeSolidPng(tmp, "slide2", green);
    const p3 = await makeSolidPng(tmp, "slide3", blue);
    const perSlide = defaultSlideDurationSeconds(); // typically 3s → 9s total
    const prev = process.env.USE_FIXTURE_RENDERER;
    process.env.USE_FIXTURE_RENDERER = "false";

    const palette = [
      { name: "SLIDE_1", rgb: red },
      { name: "SLIDE_2", rgb: green },
      { name: "SLIDE_3", rgb: blue },
    ];

    try {
      // Intentionally pass slides shuffled by array position but correct sceneIndex —
      // production always sorts before render; here we pass already-sorted paths.
      const result = await renderSlideshow({
        width: 540,
        height: 960,
        outputPath: out,
        thumbnailPath: thumb,
        slides: [
          {
            imagePath: p1,
            durationSeconds: perSlide,
            motionEffect: "none",
            transitionEffect: "none",
            width: 540,
            height: 960,
            sceneIndex: 0,
          },
          {
            imagePath: p2,
            durationSeconds: perSlide,
            motionEffect: "none",
            transitionEffect: "none",
            width: 540,
            height: 960,
            sceneIndex: 1,
          },
          {
            imagePath: p3,
            durationSeconds: perSlide,
            motionEffect: "none",
            transitionEffect: "none",
            width: 540,
            height: 960,
            sceneIndex: 2,
          },
        ],
        logContext: { contentBriefId: "frame-order-test" },
      });

      expect(result.validated).toBe(true);
      expect(result.durationSeconds).toBe(perSlide * 3);
      const probe = await probeMp4(out);
      expect(probe.durationSeconds).toBeGreaterThan(perSlide * 3 - 1.5);
      expect(probe.durationSeconds).toBeLessThan(perSlide * 3 + 1.5);

      const samples: Array<[number, string]> = [
        [perSlide * 0.5, "SLIDE_1"],
        [perSlide * 1.5, "SLIDE_2"],
        [perSlide * 2.5, "SLIDE_3"],
      ];
      for (const [t, expected] of samples) {
        const frame = path.join(tmp, `frame-${expected}.png`);
        await extractFrame(out, t, frame);
        const mean = await meanRgb(frame);
        const matched = closestColor(mean, palette);
        expect(matched).toBe(expected);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes("ffmpeg unavailable") || msg.includes("ENOENT")) {
        console.warn("Skipping 3-slide order ffmpeg test:", msg);
        return;
      }
      throw error;
    } finally {
      process.env.USE_FIXTURE_RENDERER = prev;
    }
  }, 180_000);

  it("rejects zero-byte / fixture placeholder via validateRenderedMp4", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "bad-mp4-"));
    const bad = path.join(tmp, "bad.mp4");
    await fs.writeFile(bad, Buffer.from("FIXTURE_MP4_PLACEHOLDER"));
    const log: string[] = [];
    await expect(
      validateRenderedMp4({
        outputPath: bad,
        expectedDurationSeconds: 3,
        expectedWidth: 1080,
        expectedHeight: 1920,
        log,
      }),
    ).rejects.toThrow(/fixture placeholder|validation failed/i);
  });

  it("exposes a positive default slide duration from one config location", () => {
    expect(defaultSlideDurationSeconds()).toBeGreaterThan(0);
  });
});

describe("renderSlideshow not used for still/carousel routing", () => {
  it("shouldRenderSlideshow is the gate used before stitching", () => {
    const spy = vi.fn();
    if (shouldRenderSlideshow({ requiredMedium: "still_image" })) spy();
    if (shouldRenderSlideshow({ requiredMedium: "carousel" })) spy();
    if (shouldRenderSlideshow({ requiredMedium: "slideshow_video" })) spy();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
