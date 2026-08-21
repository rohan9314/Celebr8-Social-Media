import fs from "fs/promises";
import path from "path";
import type { MediaAsset, MotionEffect, TransitionEffect } from "@/lib/generated/prisma";
import { mediaAbsolutePath } from "@/lib/media/storage";

function resolveImagePath(storageKey: string): string {
  // Tests may pass absolute fixture paths; production uses relative storage keys.
  if (path.isAbsolute(storageKey)) return storageKey;
  return mediaAbsolutePath(storageKey);
}
export interface OrderedSlideshowSlide {
  sceneIndex: number;
  slideId: string;
  slideNumber: number;
  imageAssetId: string;
  imagePath: string;
  durationSeconds: number;
  motionEffect: MotionEffect;
  transitionEffect: TransitionEffect;
  overlayText?: string;
}

export interface SlideshowSlideSpec {
  id: string;
  slideNumber: number;
  currentMediaAssetId: string | null;
  durationSeconds: number;
  motionEffect: MotionEffect;
  transitionEffect: TransitionEffect;
  overlayText?: string | null;
  generationStatus: string;
}

/**
 * Build a canonical ordered slide list from Slide.slideNumber (1-based)
 * mapped to sceneIndex (0-based). Never trusts filesystem or async completion order.
 */
export async function buildOrderedSlideshowSequence(input: {
  expectedSlides: SlideshowSlideSpec[];
  composedAssets: MediaAsset[];
}): Promise<OrderedSlideshowSlide[]> {
  const slides = [...input.expectedSlides].sort(
    (a, b) => a.slideNumber - b.slideNumber,
  );

  if (!slides.length) {
    throw new Error("slideshow_video has no planned slides");
  }

  const numbers = slides.map((s) => s.slideNumber);
  const uniqueNumbers = new Set(numbers);
  if (uniqueNumbers.size !== numbers.length) {
    throw new Error(
      `Duplicate slideNumber values in slideshow: ${numbers.join(",")}`,
    );
  }

  // Expect contiguous 1..N
  for (let i = 0; i < numbers.length; i++) {
    if (numbers[i] !== i + 1) {
      throw new Error(
        `Missing or non-contiguous slideNumber sequence (expected ${i + 1}, got ${numbers[i]}). Got: ${numbers.join(",")}`,
      );
    }
  }

  const byId = new Map(input.composedAssets.map((a) => [a.id, a]));
  const ordered: OrderedSlideshowSlide[] = [];

  for (const slide of slides) {
    if (
      slide.generationStatus !== "ready" &&
      slide.generationStatus !== "generated"
    ) {
      throw new Error(
        `Slide ${slide.slideNumber} is not ready (status=${slide.generationStatus}); refusing incomplete MP4`,
      );
    }
    if (!slide.currentMediaAssetId) {
      throw new Error(
        `Slide ${slide.slideNumber} has no currentMediaAssetId; refusing incomplete MP4`,
      );
    }
    const asset = byId.get(slide.currentMediaAssetId);
    if (!asset || asset.type !== "composed_slide" || asset.status !== "ready") {
      throw new Error(
        `Slide ${slide.slideNumber} missing ready composed_slide asset; refusing incomplete MP4`,
      );
    }
    const imagePath = resolveImagePath(asset.storageKey);
    if (asset.publicUrl && /^https?:\/\//i.test(asset.publicUrl)) {
      // Durable remote URL (e.g. Vercel Blob) — file may not exist locally.
      ordered.push({
        sceneIndex: slide.slideNumber - 1,
        slideId: slide.id,
        slideNumber: slide.slideNumber,
        imageAssetId: asset.id,
        imagePath: asset.publicUrl,
        durationSeconds: slide.durationSeconds,
        motionEffect: slide.motionEffect,
        transitionEffect: slide.transitionEffect,
        overlayText: slide.overlayText ?? undefined,
      });
      continue;
    }
    try {
      const st = await fs.stat(imagePath);
      if (!st.isFile() || st.size <= 0) {
        throw new Error("empty or missing file");
      }
    } catch {
      throw new Error(
        `Slide ${slide.slideNumber} image file missing or empty at ${asset.storageKey}`,
      );
    }

    ordered.push({
      sceneIndex: slide.slideNumber - 1,
      slideId: slide.id,
      slideNumber: slide.slideNumber,
      imageAssetId: asset.id,
      imagePath,
      durationSeconds: slide.durationSeconds,
      motionEffect: slide.motionEffect,
      transitionEffect: slide.transitionEffect,
      overlayText: slide.overlayText ?? undefined,
    });
  }

  // sceneIndex must be 0..N-1 contiguous
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].sceneIndex !== i) {
      throw new Error(
        `sceneIndex mismatch at position ${i}: got ${ordered[i].sceneIndex}`,
      );
    }
  }

  return ordered;
}

export function defaultSlideDurationSeconds(): number {
  const n = Number(
    process.env.SLIDESHOW_DEFAULT_SLIDE_DURATION_SECONDS ?? "3",
  );
  return Number.isFinite(n) && n > 0 ? n : 3;
}
