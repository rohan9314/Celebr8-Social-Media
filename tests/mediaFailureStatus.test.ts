/**
 * @vitest-environment node
 */
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { markContentGenerationFailed } from "@/lib/workflow/markContentFailed";

describe("markContentGenerationFailed", () => {
  let initiativeId = "";
  let contentBriefId = "";
  let slideshowId = "";
  let slideId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ??
      "postgresql://celebr8:celebr8@localhost:5432/celebr8?schema=public";

    const initiative = await prisma.initiative.create({
      data: {
        name: "Media fail marker test",
        status: "draft",
        objective: "o",
        primaryMessage: "m",
        platformsJson: "[]",
        tonesJson: "[]",
        targetAudienceJson: "[]",
        requestedDeliverablesJson: "{}",
      },
    });
    initiativeId = initiative.id;
    const strategy = await prisma.campaignStrategy.create({
      data: {
        initiativeId,
        centralIdea: "idea",
        campaignNarrative: "narrative",
        status: "approved",
      },
    });
    const brief = await prisma.contentBrief.create({
      data: {
        initiativeId,
        campaignStrategyId: strategy.id,
        title: "Fail test brief",
        status: "generating_images",
        platform: "instagram",
        contentType: "slideshow_video",
        requiredMedium: "slideshow_video",
        objective: "test",
        targetAudience: "test",
        coreMessage: "test",
        caption: "test",
      },
    });
    contentBriefId = brief.id;
    const slideshow = await prisma.slideshowSpecification.create({
      data: {
        contentBriefId,
        aspectRatio: "9:16",
        width: 1080,
        height: 1920,
        durationSeconds: 9,
        visualStyleJson: "{}",
        voiceoverJson: "{}",
        musicJson: "{}",
      },
    });
    slideshowId = slideshow.id;
    const slide = await prisma.slide.create({
      data: {
        slideshowSpecificationId: slideshowId,
        slideNumber: 1,
        purpose: "hook",
        imagePrompt: "test",
        generationStatus: "generating",
        durationSeconds: 3,
        motionEffect: "none",
        transitionEffect: "none",
      },
    });
    slideId = slide.id;
  });

  afterAll(async () => {
    if (initiativeId) {
      await prisma.initiative.delete({ where: { id: initiativeId } }).catch(
        () => undefined,
      );
    }
  });

  it("marks brief and in-progress slides as failed with error message", async () => {
    await markContentGenerationFailed({
      contentBriefId,
      errorMessage: "ffmpeg unavailable for slideshow stitch",
    });

    const brief = await prisma.contentBrief.findUniqueOrThrow({
      where: { id: contentBriefId },
    });
    expect(brief.status).toBe("failed");
    expect(brief.errorMessage).toContain("ffmpeg unavailable");

    const slide = await prisma.slide.findUniqueOrThrow({
      where: { id: slideId },
    });
    expect(slide.generationStatus).toBe("failed");
    expect(slide.errorMessage).toContain("ffmpeg unavailable");
  });
});
