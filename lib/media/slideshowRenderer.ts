import { createHash } from "crypto";
import fs from "fs/promises";
import {
  renderSlideshow,
  type RenderSlideshowResult,
} from "@/lib/media/renderSlideshow";
import type { MotionEffect, TransitionEffect } from "@/lib/generated/prisma";

export interface SlideshowRenderInput {
  contentId: string;
  versionId?: string;
  width: number;
  height: number;
  fps: number;
  slides: Array<{
    slideId: string;
    imagePath: string;
    durationSeconds: number;
    overlayText?: string;
    motionEffect: MotionEffect;
    transitionEffect: TransitionEffect;
    sceneIndex?: number;
  }>;
  audio?: {
    path: string;
    volume: number;
    fadeInSeconds?: number;
    fadeOutSeconds?: number;
  };
  outputPath: string;
  thumbnailPath: string;
  logContext?: {
    initiativeId?: string;
    contentBriefId?: string;
    jobId?: string;
  };
}

export interface SlideshowRenderResult {
  videoPath: string;
  thumbnailPath: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  mimeType: "video/mp4";
  checksum: string;
  fileSizeBytes: number;
  usedFixture: boolean;
  log: string[];
}

export interface SlideshowRenderer {
  render(input: SlideshowRenderInput): Promise<SlideshowRenderResult>;
}

export class FfmpegSlideshowRenderer implements SlideshowRenderer {
  async render(input: SlideshowRenderInput): Promise<SlideshowRenderResult> {
    const timeoutSec = Number(process.env.SLIDESHOW_RENDER_TIMEOUT_SECONDS ?? "300");
    const result = await Promise.race([
      renderSlideshow({
        slides: input.slides.map((s) => ({
          imagePath: s.imagePath,
          durationSeconds: s.durationSeconds,
          motionEffect: s.motionEffect,
          transitionEffect: s.transitionEffect,
          width: input.width,
          height: input.height,
          sceneIndex: s.sceneIndex,
        })),
        width: input.width,
        height: input.height,
        outputPath: input.outputPath,
        thumbnailPath: input.thumbnailPath,
        logContext: input.logContext,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`Slideshow render timed out after ${timeoutSec}s`)),
          timeoutSec * 1000,
        ),
      ),
    ]);

    return finalizeRenderResult(input, result);
  }
}

async function finalizeRenderResult(
  input: SlideshowRenderInput,
  result: RenderSlideshowResult,
): Promise<SlideshowRenderResult> {
  const videoBuf = await fs.readFile(input.outputPath);
  if (!videoBuf.byteLength) {
    throw new Error("Rendered MP4 is empty");
  }
  const maxOut = Number(process.env.SLIDESHOW_MAX_OUTPUT_BYTES ?? "0");
  if (maxOut > 0 && videoBuf.byteLength > maxOut) {
    throw new Error(`Rendered MP4 exceeds SLIDESHOW_MAX_OUTPUT_BYTES (${maxOut})`);
  }

  // Fixture placeholder is allowed in mock mode but flagged.
  const isPlaceholder = videoBuf.toString("utf8", 0, 24).includes("FIXTURE_MP4");
  if (isPlaceholder && process.env.USE_FIXTURE_RENDERER !== "true") {
    throw new Error("Render produced fixture placeholder without USE_FIXTURE_RENDERER");
  }

  await fs.access(input.thumbnailPath);

  return {
    videoPath: input.outputPath,
    thumbnailPath: input.thumbnailPath,
    width: result.width,
    height: result.height,
    fps: input.fps,
    durationSeconds: result.durationSeconds,
    mimeType: "video/mp4",
    checksum: createHash("sha256").update(videoBuf).digest("hex"),
    fileSizeBytes: videoBuf.byteLength,
    usedFixture: result.usedFixture || isPlaceholder,
    log: result.log,
  };
}

export function getSlideshowRenderer(): SlideshowRenderer {
  const kind = (process.env.SLIDESHOW_RENDERER ?? "ffmpeg").toLowerCase();
  if (kind === "remotion") {
    // Remotion not installed — keep interface swap-ready.
    return new FfmpegSlideshowRenderer();
  }
  return new FfmpegSlideshowRenderer();
}

export async function checkFfmpegAvailable(): Promise<{
  available: boolean;
  version?: string;
  error?: string;
}> {
  const { spawn } = await import("child_process");
  const bin = process.env.FFMPEG_PATH ?? "ffmpeg";
  return new Promise((resolve) => {
    const child = spawn(bin, ["-version"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => {
      out += String(d);
    });
    child.on("error", (err) =>
      resolve({ available: false, error: err.message }),
    );
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ available: true, version: out.split("\n")[0] });
      } else {
        resolve({ available: false, error: `ffmpeg exited ${code}` });
      }
    });
  });
}
