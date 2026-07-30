import { spawn } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import sharp from "sharp";
import { featureFlags } from "@/lib/config/featureFlags";
import type { MotionEffect, TransitionEffect } from "@/lib/generated/prisma";

export interface RenderSlideInput {
  imagePath: string;
  durationSeconds: number;
  motionEffect: MotionEffect;
  transitionEffect: TransitionEffect;
  width: number;
  height: number;
}

export interface RenderSlideshowInput {
  slides: RenderSlideInput[];
  width: number;
  height: number;
  outputPath: string;
  thumbnailPath: string;
}

export interface RenderSlideshowResult {
  durationSeconds: number;
  width: number;
  height: number;
  usedFixture: boolean;
  log: string[];
}

function runFfmpeg(args: string[], cwd?: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, {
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
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}

function zoompanFilter(
  motion: MotionEffect,
  durationSeconds: number,
  fps: number,
): string {
  const frames = Math.max(1, Math.round(durationSeconds * fps));
  switch (motion) {
    case "slow_zoom_out":
      return `zoompan=z='if(eq(on,1),1.2,max(1.0,zoom-0.0008))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=WXH:fps=${fps}`;
    case "pan_left_to_right":
      return `zoompan=z='1.15':x='(iw-iw/zoom)*on/${frames}':y='ih/2-(ih/zoom/2)':d=${frames}:s=WXH:fps=${fps}`;
    case "pan_right_to_left":
      return `zoompan=z='1.15':x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)':d=${frames}:s=WXH:fps=${fps}`;
    case "pan_top_to_bottom":
      return `zoompan=z='1.15':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*on/${frames}':d=${frames}:s=WXH:fps=${fps}`;
    case "pan_bottom_to_top":
      return `zoompan=z='1.15':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-on/${frames})':d=${frames}:s=WXH:fps=${fps}`;
    case "none":
      return `scale=WXH:force_original_aspect_ratio=increase,crop=WXH,fps=${fps}`;
    case "slow_zoom_in":
    default:
      return `zoompan=z='min(1.2,zoom+0.0008)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=WXH:fps=${fps}`;
  }
}

async function renderFixtureMp4(
  input: RenderSlideshowInput,
  log: string[],
): Promise<RenderSlideshowResult> {
  log.push("Using fixture renderer (USE_FIXTURE_RENDERER or ffmpeg unavailable)");
  const first = input.slides[0]?.imagePath;
  if (!first) throw new Error("No slides to render");

  // Produce a minimal valid-ish MP4 by encoding a still via ffmpeg if present,
  // otherwise write a tiny placeholder file marked as fixture.
  try {
    await runFfmpeg([
      "-y",
      "-loop",
      "1",
      "-i",
      first,
      "-t",
      String(Math.max(1, input.slides.reduce((s, x) => s + x.durationSeconds, 0))),
      "-vf",
      `scale=${input.width}:${input.height}:force_original_aspect_ratio=increase,crop=${input.width}:${input.height}`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      input.outputPath,
    ]);
  } catch {
    await fs.writeFile(
      input.outputPath,
      Buffer.from("FIXTURE_MP4_PLACEHOLDER"),
    );
    log.push("Wrote placeholder MP4 bytes (install ffmpeg for real renders)");
  }

  await sharp(first)
    .resize(Math.min(640, input.width), Math.min(640, input.height), {
      fit: "cover",
    })
    .jpeg()
    .toFile(input.thumbnailPath);

  return {
    durationSeconds: input.slides.reduce((s, x) => s + x.durationSeconds, 0),
    width: input.width,
    height: input.height,
    usedFixture: true,
    log,
  };
}

export async function renderSlideshow(
  input: RenderSlideshowInput,
): Promise<RenderSlideshowResult> {
  const log: string[] = [];
  if (featureFlags.useFixtureRenderer() || !input.slides.length) {
    return renderFixtureMp4(input, log);
  }

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "celebr8-render-"));
  const fps = 30;
  const segmentPaths: string[] = [];

  try {
    for (let i = 0; i < input.slides.length; i++) {
      const slide = input.slides[i];
      const segment = path.join(tmp, `seg-${String(i).padStart(3, "0")}.mp4`);
      const filter = zoompanFilter(
        slide.motionEffect,
        slide.durationSeconds,
        fps,
      )
        .replaceAll("WXH", `${input.width}x${input.height}`)
        .replaceAll("WXH", `${input.width}x${input.height}`);

      try {
        await runFfmpeg([
          "-y",
          "-loop",
          "1",
          "-i",
          slide.imagePath,
          "-t",
          String(slide.durationSeconds),
          "-vf",
          filter,
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-an",
          segment,
        ]);
        segmentPaths.push(segment);
        log.push(`Rendered segment ${i + 1}/${input.slides.length}`);
      } catch (error) {
        log.push(
          `Segment render failed, falling back to fixture: ${error instanceof Error ? error.message : String(error)}`,
        );
        return renderFixtureMp4(input, log);
      }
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
      .resize(Math.min(640, input.width), Math.min(640, input.height), {
        fit: "cover",
      })
      .jpeg()
      .toFile(input.thumbnailPath);

    return {
      durationSeconds: input.slides.reduce((s, x) => s + x.durationSeconds, 0),
      width: input.width,
      height: input.height,
      usedFixture: false,
      log,
    };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}
