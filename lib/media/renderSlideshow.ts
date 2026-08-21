import { spawn } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import sharp from "sharp";
import { featureFlags } from "@/lib/config/featureFlags";
import type { MotionEffect, TransitionEffect } from "@/lib/generated/prisma";
import { defaultSlideDurationSeconds } from "@/lib/media/slideshowSequence";
import {
  resolveFfmpegPath,
  resolveFfprobePath,
} from "@/lib/media/ffmpegPaths";

export interface RenderSlideInput {
  imagePath: string;
  durationSeconds: number;
  motionEffect: MotionEffect;
  transitionEffect: TransitionEffect;
  width: number;
  height: number;
  sceneIndex?: number;
}

export interface RenderSlideshowInput {
  slides: RenderSlideInput[];
  width: number;
  height: number;
  outputPath: string;
  thumbnailPath: string;
  /** Structured context for logs (no secrets). */
  logContext?: {
    initiativeId?: string;
    contentBriefId?: string;
    jobId?: string;
  };
}

export interface RenderSlideshowResult {
  durationSeconds: number;
  width: number;
  height: number;
  usedFixture: boolean;
  log: string[];
  validated: boolean;
}

function ffmpegBin(): string {
  return resolveFfmpegPath();
}

function ffprobeBin(): string {
  return resolveFfprobePath();
}

function even(n: number): number {
  const v = Math.max(2, Math.round(n));
  return v % 2 === 0 ? v : v + 1;
}

function runProcess(
  bin: string,
  args: string[],
  cwd?: string,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${bin} exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}

function runFfmpeg(args: string[], cwd?: string) {
  return runProcess(ffmpegBin(), args, cwd);
}

export async function probeMp4(filePath: string): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
  codec?: string;
  hasVideo: boolean;
}> {
  const { stdout } = await runProcess(ffprobeBin(), [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height,codec_name:format=duration",
    "-of",
    "json",
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ width?: number; height?: number; codec_name?: string }>;
    format?: { duration?: string };
  };
  const stream = parsed.streams?.[0];
  const durationSeconds = Number(parsed.format?.duration ?? 0);
  return {
    durationSeconds,
    width: stream?.width ?? 0,
    height: stream?.height ?? 0,
    codec: stream?.codec_name,
    hasVideo: Boolean(stream),
  };
}

export async function validateRenderedMp4(input: {
  outputPath: string;
  expectedDurationSeconds: number;
  expectedWidth: number;
  expectedHeight: number;
  log: string[];
}): Promise<void> {
  const st = await fs.stat(input.outputPath);
  if (!st.isFile() || st.size <= 0) {
    throw new Error("MP4 validation failed: file missing or zero bytes");
  }

  // Reject fixture placeholder bytes
  const head = Buffer.alloc(24);
  const fh = await fs.open(input.outputPath, "r");
  try {
    await fh.read(head, 0, 24, 0);
  } finally {
    await fh.close();
  }
  if (head.toString("utf8").includes("FIXTURE_MP4")) {
    throw new Error("MP4 validation failed: fixture placeholder is not a valid video");
  }

  let probe: Awaited<ReturnType<typeof probeMp4>>;
  try {
    probe = await probeMp4(input.outputPath);
  } catch (error) {
    throw new Error(
      `MP4 validation failed (ffprobe): ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!probe.hasVideo) {
    throw new Error("MP4 validation failed: no video stream");
  }
  if (probe.width < 2 || probe.height < 2) {
    throw new Error(
      `MP4 validation failed: invalid dimensions ${probe.width}x${probe.height}`,
    );
  }
  if (probe.codec && probe.codec !== "h264") {
    input.log.push(`Warning: unexpected codec ${probe.codec} (expected h264)`);
  }

  const tolerance = Math.max(1.5, input.expectedDurationSeconds * 0.2);
  if (
    !Number.isFinite(probe.durationSeconds) ||
    Math.abs(probe.durationSeconds - input.expectedDurationSeconds) > tolerance
  ) {
    throw new Error(
      `MP4 validation failed: duration ${probe.durationSeconds.toFixed(2)}s vs expected ~${input.expectedDurationSeconds.toFixed(2)}s`,
    );
  }

  input.log.push(
    `MP4 validated: ${st.size} bytes, ${probe.width}x${probe.height}, ${probe.durationSeconds.toFixed(2)}s, codec=${probe.codec ?? "unknown"}`,
  );
}

function zoompanFilter(
  motion: MotionEffect,
  durationSeconds: number,
  fps: number,
  width: number,
  height: number,
): string {
  const frames = Math.max(1, Math.round(durationSeconds * fps));
  const s = `${width}x${height}`;
  // Input is already normalized to WxH; zoompan keeps that canvas.
  switch (motion) {
    case "slow_zoom_out":
      return `zoompan=z='if(eq(on,1),1.2,max(1.0,zoom-0.0008))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${s}:fps=${fps}`;
    case "pan_left_to_right":
      return `zoompan=z='1.15':x='(iw-iw/zoom)*on/${frames}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${s}:fps=${fps}`;
    case "pan_right_to_left":
      return `zoompan=z='1.15':x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)':d=${frames}:s=${s}:fps=${fps}`;
    case "pan_top_to_bottom":
      return `zoompan=z='1.15':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*on/${frames}':d=${frames}:s=${s}:fps=${fps}`;
    case "pan_bottom_to_top":
      return `zoompan=z='1.15':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-on/${frames})':d=${frames}:s=${s}:fps=${fps}`;
    case "none":
      return `fps=${fps},format=yuv420p`;
    case "slow_zoom_in":
    default:
      return `zoompan=z='min(1.2,zoom+0.0008)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${s}:fps=${fps}`;
  }
}

async function normalizeSlideImage(
  imagePath: string,
  width: number,
  height: number,
  outPath: string,
): Promise<void> {
  const w = even(width);
  const h = even(height);
  await sharp(imagePath)
    .rotate() // honor EXIF orientation
    .resize(w, h, { fit: "cover", position: "centre" })
    .png()
    .toFile(outPath);
}

/**
 * Fixture mode still stitches EVERY slide (same concat contract as production).
 * It only skips Ken Burns / fancy filters for speed — never “first image only”.
 */
async function renderFixtureMp4(
  input: RenderSlideshowInput,
  log: string[],
): Promise<RenderSlideshowResult> {
  log.push(
    "Using fixture renderer (USE_FIXTURE_RENDERER=true) — multi-slide concat, no motion filters",
  );
  if (!input.slides.length) throw new Error("No slides to render");

  const width = even(input.width);
  const height = even(input.height);
  const fps = Number(process.env.SLIDESHOW_DEFAULT_FPS ?? "30") || 30;
  const expectedDuration = input.slides.reduce(
    (s, x) => s + (x.durationSeconds || defaultSlideDurationSeconds()),
    0,
  );

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "celebr8-fixture-"));
  const segmentPaths: string[] = [];
  try {
    for (let i = 0; i < input.slides.length; i++) {
      const slide = input.slides[i];
      const duration =
        slide.durationSeconds > 0
          ? slide.durationSeconds
          : defaultSlideDurationSeconds();
      const normalized = path.join(
        tmp,
        `norm-${String(i).padStart(3, "0")}.png`,
      );
      const segment = path.join(tmp, `seg-${String(i).padStart(3, "0")}.mp4`);
      await normalizeSlideImage(slide.imagePath, width, height, normalized);
      await runFfmpeg([
        "-y",
        "-loop",
        "1",
        "-i",
        normalized,
        "-t",
        String(duration),
        "-vf",
        `fps=${fps},format=yuv420p`,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "-movflags",
        "+faststart",
        segment,
      ]);
      segmentPaths.push(segment);
      log.push(
        `Fixture segment sceneIndex=${slide.sceneIndex ?? i} (${i + 1}/${input.slides.length})`,
      );
    }

    const listFile = path.join(tmp, "concat.txt");
    await fs.writeFile(
      listFile,
      segmentPaths.map((p) => `file '${p.replaceAll("'", "'\\''")}'`).join("\n"),
    );
    await runFfmpeg([
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listFile,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      input.outputPath,
    ]);

    await sharp(input.slides[0].imagePath)
      .resize(Math.min(640, width), Math.min(640, height), { fit: "cover" })
      .jpeg()
      .toFile(input.thumbnailPath);

    await validateRenderedMp4({
      outputPath: input.outputPath,
      expectedDurationSeconds: expectedDuration,
      expectedWidth: width,
      expectedHeight: height,
      log,
    });

    return {
      durationSeconds: expectedDuration,
      width,
      height,
      usedFixture: true,
      log,
      validated: true,
    };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function renderSlideshow(
  input: RenderSlideshowInput,
): Promise<RenderSlideshowResult> {
  const log: string[] = [];
  const ctx = input.logContext ?? {};
  const width = even(input.width);
  const height = even(input.height);
  const fps = Number(process.env.SLIDESHOW_DEFAULT_FPS ?? "30") || 30;

  if (!input.slides.length) {
    throw new Error("Cannot render slideshow with zero slides");
  }

  const expectedDuration = input.slides.reduce(
    (sum, s) => sum + (s.durationSeconds || defaultSlideDurationSeconds()),
    0,
  );

  log.push(
    JSON.stringify({
      event: "slideshow_render_start",
      ...ctx,
      expectedSlideCount: input.slides.length,
      sceneIndexes: input.slides.map((s, i) => s.sceneIndex ?? i),
      expectedDurationSeconds: expectedDuration,
      width,
      height,
      fps,
    }),
  );

  if (featureFlags.useFixtureRenderer()) {
    return renderFixtureMp4({ ...input, width, height }, log);
  }

  // Probe ffmpeg availability early
  try {
    await runFfmpeg(["-version"]);
  } catch (error) {
    throw new Error(
      `ffmpeg unavailable (${ffmpegBin()}): ${error instanceof Error ? error.message : String(error)}. Install ffmpeg or set USE_FIXTURE_RENDERER=true for tests.`,
    );
  }

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "celebr8-render-"));
  const segmentPaths: string[] = [];

  try {
    for (let i = 0; i < input.slides.length; i++) {
      const slide = input.slides[i];
      const duration =
        slide.durationSeconds > 0
          ? slide.durationSeconds
          : defaultSlideDurationSeconds();
      const normalized = path.join(
        tmp,
        `norm-${String(i).padStart(3, "0")}.png`,
      );
      const segment = path.join(tmp, `seg-${String(i).padStart(3, "0")}.mp4`);

      await normalizeSlideImage(slide.imagePath, width, height, normalized);

      const filter = zoompanFilter(
        slide.motionEffect,
        duration,
        fps,
        width,
        height,
      );

      await runFfmpeg([
        "-y",
        "-loop",
        "1",
        "-i",
        normalized,
        "-t",
        String(duration),
        "-vf",
        filter,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "-movflags",
        "+faststart",
        segment,
      ]);
      segmentPaths.push(segment);
      log.push(
        `Rendered segment sceneIndex=${slide.sceneIndex ?? i} (${i + 1}/${input.slides.length}) duration=${duration}s`,
      );
    }

    // Simple concat — transitions are recorded on slides but reliability-first.
    // Crossfade can be added later without changing the ordering contract.
    const listFile = path.join(tmp, "concat.txt");
    await fs.writeFile(
      listFile,
      segmentPaths.map((p) => `file '${p.replaceAll("'", "'\\''")}'`).join("\n"),
    );

    await runFfmpeg([
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listFile,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      input.outputPath,
    ]);

    await sharp(input.slides[0].imagePath)
      .resize(Math.min(640, width), Math.min(640, height), { fit: "cover" })
      .jpeg()
      .toFile(input.thumbnailPath);

    await validateRenderedMp4({
      outputPath: input.outputPath,
      expectedDurationSeconds: expectedDuration,
      expectedWidth: width,
      expectedHeight: height,
      log,
    });

    log.push(
      JSON.stringify({
        event: "slideshow_render_complete",
        ...ctx,
        outputPath: input.outputPath,
        durationSeconds: expectedDuration,
        validated: true,
      }),
    );

    return {
      durationSeconds: expectedDuration,
      width,
      height,
      usedFixture: false,
      log,
      validated: true,
    };
  } catch (error) {
    log.push(
      JSON.stringify({
        event: "slideshow_render_failed",
        ...ctx,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    // Fail closed — never write a fake MP4 unless fixture mode is explicit.
    throw error;
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}
