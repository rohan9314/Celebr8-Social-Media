import { createHash } from "crypto";
import type { MotionEffect, TransitionEffect } from "@/lib/generated/prisma";

export const DEFAULT_SLIDE_DURATION_SECONDS = 3.5;
export const DEFAULT_FIRST_SLIDE_DURATION_SECONDS = 4;
export const DEFAULT_FINAL_SLIDE_DURATION_SECONDS = 4;
export const DEFAULT_TRANSITION_DURATION_SECONDS = 0.5;
export const DEFAULT_FPS = 30;

export type RenderPlanProviderName = "deterministic" | "openai" | "deepseek";

export interface RenderPlanSlideInput {
  imageAssetId: string;
  order: number;
  durationSeconds?: number;
  motionEffect?: MotionEffect;
  transitionEffect?: TransitionEffect;
  overlayText?: string;
}

export interface RenderPlanGenerationInput {
  contentId: string;
  versionId?: string;
  width: number;
  height: number;
  fps?: number;
  slides: RenderPlanSlideInput[];
  audioRequested?: boolean;
}

export interface SlideshowRenderPlan {
  version: 1;
  requiredMedium: "slideshow_video";
  width: number;
  height: number;
  fps: number;
  totalDurationSeconds: number;
  slides: Array<{
    imageAssetId: string;
    order: number;
    durationSeconds: number;
    motionEffect: MotionEffect;
    transitionEffect: TransitionEffect;
    overlayText?: string;
  }>;
  audio?: {
    enabled: boolean;
    mood?: string;
    assetId?: string;
  };
}

const MOTION_ROTATION: MotionEffect[] = [
  "slow_zoom_in",
  "pan_left_to_right",
  "slow_zoom_out",
  "pan_right_to_left",
];

export function hashRenderPlan(plan: SlideshowRenderPlan): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        slides: plan.slides.map((s) => ({
          imageAssetId: s.imageAssetId,
          order: s.order,
          durationSeconds: s.durationSeconds,
          motionEffect: s.motionEffect,
          transitionEffect: s.transitionEffect,
          overlayText: s.overlayText ?? "",
        })),
        audio: plan.audio ?? null,
      }),
    )
    .digest("hex")
    .slice(0, 24);
}

export function recalculateTotalDuration(
  slides: Array<{ durationSeconds: number }>,
): number {
  return slides.reduce((sum, s) => sum + s.durationSeconds, 0);
}

export function buildDeterministicRenderPlan(
  input: RenderPlanGenerationInput,
): SlideshowRenderPlan {
  const fps = input.fps ?? Number(process.env.SLIDESHOW_DEFAULT_FPS ?? DEFAULT_FPS);
  const maxSlides = Number(process.env.SLIDESHOW_MAX_SLIDES ?? "20");
  const maxDuration = Number(process.env.SLIDESHOW_MAX_DURATION_SECONDS ?? "120");

  if (input.slides.length < 2) {
    throw new Error("slideshow_video render plan requires at least two images");
  }
  if (input.slides.length > maxSlides) {
    throw new Error(`Too many slides (${input.slides.length} > ${maxSlides})`);
  }

  const ordered = [...input.slides].sort((a, b) => a.order - b.order);
  const slides = ordered.map((slide, index) => {
    const isFirst = index === 0;
    const isLast = index === ordered.length - 1;
    const duration =
      slide.durationSeconds ??
      (isFirst
        ? DEFAULT_FIRST_SLIDE_DURATION_SECONDS
        : isLast
          ? DEFAULT_FINAL_SLIDE_DURATION_SECONDS
          : DEFAULT_SLIDE_DURATION_SECONDS);

    return {
      imageAssetId: slide.imageAssetId,
      order: index + 1,
      durationSeconds: duration,
      motionEffect:
        slide.motionEffect ??
        (isLast ? ("none" as const) : MOTION_ROTATION[index % MOTION_ROTATION.length]),
      transitionEffect: slide.transitionEffect ?? ("crossfade" as const),
      overlayText: slide.overlayText,
    };
  });

  const totalDurationSeconds = recalculateTotalDuration(slides);
  if (totalDurationSeconds > maxDuration) {
    throw new Error(
      `Slideshow duration ${totalDurationSeconds}s exceeds max ${maxDuration}s`,
    );
  }

  return {
    version: 1,
    requiredMedium: "slideshow_video",
    width: input.width,
    height: input.height,
    fps,
    totalDurationSeconds,
    slides,
    audio: {
      enabled: Boolean(input.audioRequested),
    },
  };
}

export function validateRenderPlanAgainstAssets(
  plan: SlideshowRenderPlan,
  allowedAssetIds: Set<string>,
): void {
  if (plan.requiredMedium !== "slideshow_video") {
    throw new Error("Render plan requiredMedium must remain slideshow_video");
  }
  for (const slide of plan.slides) {
    if (!allowedAssetIds.has(slide.imageAssetId)) {
      throw new Error(
        `Render plan references unknown image asset ${slide.imageAssetId}`,
      );
    }
  }
}

export interface RenderPlanGenerator {
  createRenderPlan(
    input: RenderPlanGenerationInput,
  ): Promise<SlideshowRenderPlan>;
}

export class DeterministicRenderPlanGenerator implements RenderPlanGenerator {
  async createRenderPlan(
    input: RenderPlanGenerationInput,
  ): Promise<SlideshowRenderPlan> {
    return buildDeterministicRenderPlan(input);
  }
}

function coerceLlmPlan(
  raw: unknown,
  input: RenderPlanGenerationInput,
): SlideshowRenderPlan {
  if (!raw || typeof raw !== "object") {
    throw new Error("LLM render plan was not an object");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.requiredMedium && obj.requiredMedium !== "slideshow_video") {
    throw new Error("LLM cannot change requiredMedium away from slideshow_video");
  }
  const allowedIds = new Set(input.slides.map((s) => s.imageAssetId));
  const llmSlides = Array.isArray(obj.slides) ? obj.slides : [];
  const byId = new Map(
    llmSlides
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
      .map((s) => [String(s.imageAssetId ?? ""), s]),
  );

  // Preserve every input image; LLM may only adjust timing/motion/overlay.
  const merged = buildDeterministicRenderPlan(input);
  merged.slides = merged.slides.map((slide) => {
    const hint = byId.get(slide.imageAssetId);
    if (!hint) return slide;
    const duration =
      typeof hint.durationSeconds === "number" && hint.durationSeconds > 0
        ? hint.durationSeconds
        : slide.durationSeconds;
    return {
      ...slide,
      durationSeconds: duration,
      motionEffect:
        typeof hint.motionEffect === "string"
          ? (hint.motionEffect as MotionEffect)
          : slide.motionEffect,
      transitionEffect:
        typeof hint.transitionEffect === "string"
          ? (hint.transitionEffect as TransitionEffect)
          : slide.transitionEffect,
      overlayText:
        typeof hint.overlayText === "string"
          ? hint.overlayText
          : slide.overlayText,
    };
  });

  for (const id of byId.keys()) {
    if (id && !allowedIds.has(id)) {
      throw new Error(`LLM inventored unknown image asset ${id}`);
    }
  }

  merged.totalDurationSeconds = recalculateTotalDuration(merged.slides);
  validateRenderPlanAgainstAssets(merged, allowedIds);
  // Never trust LLM audio fabrication
  merged.audio = { enabled: Boolean(input.audioRequested) };
  return merged;
}

/** Optional LLM plan — falls back to deterministic on any failure. */
export class LlmAssistRenderPlanGenerator implements RenderPlanGenerator {
  constructor(
    private readonly provider: RenderPlanProviderName,
    private readonly fallback = new DeterministicRenderPlanGenerator(),
  ) {}

  async createRenderPlan(
    input: RenderPlanGenerationInput,
  ): Promise<SlideshowRenderPlan> {
    try {
      const { OpenAIAdapter } = await import("@/lib/llm/openaiAdapter");
      const { DeepSeekAdapter } = await import("@/lib/llm/deepseekAdapter");
      const llm =
        this.provider === "openai"
          ? new OpenAIAdapter()
          : new DeepSeekAdapter();
      if (!llm.isConfigured()) {
        return this.fallback.createRenderPlan(input);
      }

      const modelHint =
        this.provider === "deepseek"
          ? process.env.DEEPSEEK_RENDER_PLAN_MODEL ??
            process.env.DEEPSEEK_MODEL
          : process.env.OPENAI_RENDER_PLAN_MODEL ?? process.env.OPENAI_MODEL;

      const result = await llm.complete({
        messages: [
          {
            role: "system",
            content:
              "Return strict JSON for a slideshow render plan. Do not invent asset IDs, file paths, or audio. requiredMedium must be slideshow_video. You may only suggest durationSeconds, motionEffect, transitionEffect, and overlayText for existing imageAssetIds.",
          },
          {
            role: "user",
            content: JSON.stringify({
              modelHint,
              width: input.width,
              height: input.height,
              fps: input.fps ?? DEFAULT_FPS,
              slides: input.slides,
            }),
          },
        ],
        temperature: 0.2,
        maxTokens: 2000,
        jsonMode: true,
      });

      const parsed = JSON.parse(result.content) as unknown;
      return coerceLlmPlan(parsed, input);
    } catch {
      return this.fallback.createRenderPlan(input);
    }
  }
}

/** Test double that always falls back after a simulated LLM failure. */
export class MockFailingRenderPlanGenerator implements RenderPlanGenerator {
  constructor(
    private readonly fallback = new DeterministicRenderPlanGenerator(),
  ) {}

  async createRenderPlan(
    input: RenderPlanGenerationInput,
  ): Promise<SlideshowRenderPlan> {
    return this.fallback.createRenderPlan(input);
  }
}

export function getRenderPlanGenerator(): RenderPlanGenerator {
  const raw = (process.env.RENDER_PLAN_PROVIDER ?? "deterministic").toLowerCase();
  if (raw === "openai" || raw === "deepseek") {
    return new LlmAssistRenderPlanGenerator(raw);
  }
  return new DeterministicRenderPlanGenerator();
}
