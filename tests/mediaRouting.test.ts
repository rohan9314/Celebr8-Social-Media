import { describe, expect, it } from "vitest";
import {
  assertMediumImageCounts,
  contentTypeFromRequiredMedium,
  parseRequiredMedium,
  requiredMediumFromContentType,
  shouldRenderSlideshow,
} from "@/lib/media/requiredMedium";
import {
  buildDeterministicRenderPlan,
  hashRenderPlan,
  LlmAssistRenderPlanGenerator,
  recalculateTotalDuration,
  validateRenderPlanAgainstAssets,
} from "@/lib/media/renderPlan";
import { getSlideshowRenderer } from "@/lib/media/slideshowRenderer";

describe("required medium routing", () => {
  it("maps content types to required mediums without using image counts", () => {
    expect(requiredMediumFromContentType("single_image")).toBe("still_image");
    expect(requiredMediumFromContentType("carousel")).toBe("carousel");
    expect(requiredMediumFromContentType("slideshow_video")).toBe(
      "slideshow_video",
    );
    expect(requiredMediumFromContentType("text_post")).toBe("text_only");
  });

  it("does not render still images or carousels by default", () => {
    expect(
      shouldRenderSlideshow({ requiredMedium: "still_image" }),
    ).toBe(false);
    expect(shouldRenderSlideshow({ requiredMedium: "carousel" })).toBe(false);
    expect(
      shouldRenderSlideshow({
        requiredMedium: "carousel",
        convertCarouselToVideo: true,
      }),
    ).toBe(true);
    expect(
      shouldRenderSlideshow({ requiredMedium: "slideshow_video" }),
    ).toBe(true);
  });

  it("validates image counts per medium", () => {
    expect(() =>
      assertMediumImageCounts({ requiredMedium: "still_image", imageCount: 1 }),
    ).not.toThrow();
    expect(() =>
      assertMediumImageCounts({ requiredMedium: "still_image", imageCount: 2 }),
    ).toThrow(/exactly one/);
    expect(() =>
      assertMediumImageCounts({ requiredMedium: "carousel", imageCount: 2 }),
    ).not.toThrow();
    expect(() =>
      assertMediumImageCounts({
        requiredMedium: "slideshow_video",
        imageCount: 0,
      }),
    ).toThrow(/at least one/);
    expect(() =>
      assertMediumImageCounts({
        requiredMedium: "slideshow_video",
        imageCount: 1,
      }),
    ).not.toThrow();
  });

  it("round-trips medium ↔ content type", () => {
    expect(contentTypeFromRequiredMedium("still_image")).toBe("single_image");
    expect(parseRequiredMedium("still_image")).toBe("still_image");
    expect(parseRequiredMedium(undefined, "carousel")).toBe("carousel");
  });
});

describe("deterministic render plan", () => {
  it("preserves order and recalculates duration", () => {
    const plan = buildDeterministicRenderPlan({
      contentId: "c1",
      width: 1080,
      height: 1920,
      slides: [
        { imageAssetId: "a", order: 2 },
        { imageAssetId: "b", order: 1 },
        { imageAssetId: "c", order: 3 },
      ],
    });
    expect(plan.requiredMedium).toBe("slideshow_video");
    expect(plan.slides.map((s) => s.imageAssetId)).toEqual(["b", "a", "c"]);
    expect(plan.totalDurationSeconds).toBe(
      recalculateTotalDuration(plan.slides),
    );
    expect(hashRenderPlan(plan)).toHaveLength(24);
  });

  it("rejects unknown asset IDs from a plan", () => {
    const plan = buildDeterministicRenderPlan({
      contentId: "c1",
      width: 1080,
      height: 1080,
      slides: [
        { imageAssetId: "a", order: 1 },
        { imageAssetId: "b", order: 2 },
      ],
    });
    expect(() =>
      validateRenderPlanAgainstAssets(plan, new Set(["a"])),
    ).toThrow(/unknown image asset/);
  });

  it("falls back when LLM provider is unavailable", async () => {
    const prev = process.env.RENDER_PLAN_PROVIDER;
    process.env.RENDER_PLAN_PROVIDER = "openai";
    delete process.env.OPENAI_API_KEY;
    const gen = new LlmAssistRenderPlanGenerator("openai");
    const plan = await gen.createRenderPlan({
      contentId: "c1",
      width: 1080,
      height: 1920,
      slides: [
        { imageAssetId: "a", order: 1 },
        { imageAssetId: "b", order: 2 },
      ],
    });
    expect(plan.slides).toHaveLength(2);
    expect(plan.requiredMedium).toBe("slideshow_video");
    process.env.RENDER_PLAN_PROVIDER = prev;
  });

  it("changing overlay text changes render plan hash", () => {
    const base = {
      contentId: "c1",
      width: 1080,
      height: 1920,
      slides: [
        { imageAssetId: "a", order: 1, overlayText: "One" },
        { imageAssetId: "b", order: 2, overlayText: "Two" },
      ],
    };
    const a = hashRenderPlan(buildDeterministicRenderPlan(base));
    const b = hashRenderPlan(
      buildDeterministicRenderPlan({
        ...base,
        slides: [
          { imageAssetId: "a", order: 1, overlayText: "One changed" },
          { imageAssetId: "b", order: 2, overlayText: "Two" },
        ],
      }),
    );
    expect(a).not.toBe(b);
  });
});

describe("slideshow renderer interface", () => {
  it("exposes ffmpeg renderer by default", () => {
    const renderer = getSlideshowRenderer();
    expect(renderer.render).toBeTypeOf("function");
  });
});
