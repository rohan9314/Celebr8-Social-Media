import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createInitiative } from "@/lib/workflow/initiativeService";
import { runWorkerLoop } from "@/lib/jobs/worker";
import { assertContentVersionPublishable } from "@/lib/workflow/approvalGuard";
import { recordZohoDecision } from "@/lib/zoho/client";
import { requestRevision } from "@/lib/workflow/revisionService";
import { scheduleApprovedContent } from "@/lib/workflow/publishing";
import {
  assertNoForbiddenVideoProposals,
  assertOverlayTextNotInImagePrompt,
  hermesCampaignStrategySchema,
} from "@/lib/hermes/schemas";
import { buildMockStrategy } from "@/lib/hermes/campaignPlanning";
import { canInitiativeTransition } from "@/lib/workflow/stateTransitions";
import { MockImageProvider } from "@/lib/media/imageProviders";
import { composeSlide } from "@/lib/media/composeSlide";

beforeAll(() => {
  process.env.USE_MOCK_HERMES = "true";
  process.env.USE_MOCK_IMAGE_PROVIDER = "true";
  process.env.USE_MOCK_ZOHO = "true";
  process.env.USE_MOCK_SLACK = "true";
  process.env.USE_FIXTURE_RENDERER = "true";
  process.env.REQUIRE_HUMAN_APPROVAL = "true";
  process.env.IMAGE_GENERATION_ENABLED = "true";
  process.env.SLIDESHOW_RENDERING_ENABLED = "true";
  process.env.ZOHO_SUBMISSION_ENABLED = "true";
  process.env.PUBLISHING_ENABLED = "true";
  process.env.CELEBR8_SLACK_INITIATIVE_CREATOR_USER_IDS = "U_TEST_CREATOR";
  process.env.CELEBR8_SLACK_APPROVER_USER_IDS = "U_TEST_APPROVER";
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ??
    "postgresql://celebr8:celebr8@localhost:5432/celebr8?schema=public";
});

describe("Hermes schemas", () => {
  it("rejects forbidden video proposals", () => {
    expect(() =>
      assertNoForbiddenVideoProposals("We should use text-to-video here"),
    ).toThrow(/forbidden video/);
  });

  it("rejects overlay text inside image prompts", () => {
    expect(() =>
      assertOverlayTextNotInImagePrompt("Scene with caption: Hello world"),
    ).toThrow(/overlay/);
  });

  it("accepts mock strategy shape", async () => {
    const initiative = await prisma.initiative.create({
      data: {
        name: "Schema Test",
        objective: "obj",
        primaryMessage: "msg",
        targetAudienceJson: '["a"]',
        platformsJson: '["instagram"]',
        tonesJson: '["warm"]',
        requestedDeliverablesJson: '{"slideshowVideos":1}',
        status: "draft",
      },
    });
    const strategy = buildMockStrategy(initiative);
    expect(() => hermesCampaignStrategySchema.parse(strategy)).not.toThrow();
    await prisma.initiative.delete({ where: { id: initiative.id } });
  });
});

describe("State transitions", () => {
  it("allows draft -> submitted", () => {
    expect(canInitiativeTransition("draft", "submitted")).toBe(true);
  });
  it("rejects completed -> planning", () => {
    expect(canInitiativeTransition("completed", "planning")).toBe(false);
  });
});

describe("Media", () => {
  it("mock provider returns png buffer", async () => {
    const provider = new MockImageProvider();
    const img = await provider.generateImage({
      prompt: "test",
      width: 1080,
      height: 1920,
      idempotencyKey: "test-key",
    });
    expect(img.mimeType).toBe("image/png");
    expect(img.buffer.byteLength).toBeGreaterThan(100);
  });

  it("composeSlide adds overlay without throwing", async () => {
    const provider = new MockImageProvider();
    const img = await provider.generateImage({
      prompt: "bg",
      width: 800,
      height: 800,
      idempotencyKey: "compose-key",
    });
    const composed = await composeSlide({
      background: img.buffer,
      width: 800,
      height: 800,
      overlayText: "Their stories deserve a home.",
      showBrandMark: true,
      cta: "Explore Celebr8.life",
    });
    expect(composed.buffer.byteLength).toBeGreaterThan(img.buffer.byteLength / 2);
  });
});

describe("End-to-end initiative workflow", () => {
  it("runs initiative -> slideshow -> zoho -> revision -> approval guard", async () => {
    const initiative = await createInitiative({
      name: `E2E ${Date.now()}`,
      objective: "Encourage memory preservation",
      targetAudience: ["Adults 30-55"],
      primaryMessage: "Preserving stories is a meaningful gift.",
      platforms: ["instagram"],
      tones: ["warm", "hopeful"],
      callToAction: "Start at Celebr8.life",
      requestedDeliverables: {
        slideshowVideos: 1,
        imagePosts: 0,
        carouselPosts: 0,
        textPosts: 0,
      },
      strategyApprovalRequired: false,
      createdFrom: "api",
      idempotencyKey: `e2e:${Date.now()}`,
    });

    await runWorkerLoop({ maxJobs: 40, idleMs: 20 });

    const detail = await prisma.initiative.findUniqueOrThrow({
      where: { id: initiative.id },
      include: {
        strategy: true,
        contentBriefs: {
          include: {
            slideshow: { include: { slides: true } },
            versions: true,
            reviewPackages: true,
            mediaAssets: true,
          },
        },
        auditEvents: true,
        jobs: true,
      },
    });

    expect(detail.strategy).toBeTruthy();
    const brief = detail.contentBriefs.find(
      (b) => b.contentType === "slideshow_video",
    );
    expect(brief).toBeTruthy();
    expect(brief!.requiredMedium).toBe("slideshow_video");
    expect(brief!.slideshow?.slides.length).toBeGreaterThanOrEqual(3);
    expect(brief!.versions.length).toBeGreaterThanOrEqual(1);
    expect(brief!.reviewPackages.length).toBeGreaterThanOrEqual(1);
    expect(
      brief!.mediaAssets.some((a) => a.type === "slideshow_video"),
    ).toBe(true);

    const v1 = brief!.versions[0];
    await expect(
      assertContentVersionPublishable({
        contentBriefId: brief!.id,
        contentVersionId: v1.id,
        platform: brief!.platform,
      }),
    ).rejects.toThrow(/approval/i);

    const slide2 = brief!.slideshow!.slides.find((s) => s.slideNumber === 2);
    expect(slide2).toBeTruthy();

    await requestRevision({
      contentBriefId: brief!.id,
      type: "regenerate_slide",
      targetSlideId: slide2!.id,
      instruction: "Make slide 2 more hopeful",
      source: "web",
    });

    await runWorkerLoop({ maxJobs: 40, idleMs: 20 });

    const afterRev = await prisma.contentBrief.findUniqueOrThrow({
      where: { id: brief!.id },
      include: {
        versions: { orderBy: { versionNumber: "desc" } },
        reviewPackages: { orderBy: { createdAt: "desc" } },
        slideshow: { include: { slides: true } },
      },
    });

    expect(afterRev.versions[0].versionNumber).toBeGreaterThan(1);
    const v2 = afterRev.versions[0];
    const pkg = afterRev.reviewPackages[0];
    expect(pkg).toBeTruthy();

    await recordZohoDecision({
      reviewPackageId: pkg.id,
      decision: "approved",
      actorDisplayName: "Steve",
      actorExternalId: "U_TEST_APPROVER",
      source: "zoho",
    });

    await assertContentVersionPublishable({
      contentBriefId: brief!.id,
      contentVersionId: v2.id,
      platform: brief!.platform,
    });

    await expect(
      assertContentVersionPublishable({
        contentBriefId: brief!.id,
        contentVersionId: v1.id,
        platform: brief!.platform,
      }),
    ).rejects.toThrow();

    const record = await scheduleApprovedContent({
      contentBriefId: brief!.id,
      contentVersionId: v2.id,
    });
    expect(record.status).toBe("scheduled");

    const audits = await prisma.auditEvent.count({
      where: { initiativeId: initiative.id },
    });
    expect(audits).toBeGreaterThan(5);
  }, 180_000);

  it("keeps still_image as still image (no MP4) and submits to Zoho review", async () => {
    const initiative = await createInitiative({
      name: `E2E still ${Date.now()}`,
      objective: "Encourage memory preservation",
      targetAudience: ["Adults 30-55"],
      primaryMessage: "Preserving stories is a meaningful gift.",
      platforms: ["instagram"],
      tones: ["warm"],
      callToAction: "Start at Celebr8.life",
      requestedDeliverables: {
        slideshowVideos: 0,
        imagePosts: 1,
        carouselPosts: 0,
        textPosts: 0,
      },
      strategyApprovalRequired: false,
      createdFrom: "api",
      idempotencyKey: `e2e-still:${Date.now()}`,
    });

    await runWorkerLoop({ maxJobs: 40, idleMs: 20 });

    const brief = await prisma.contentBrief.findFirstOrThrow({
      where: { initiativeId: initiative.id, contentType: "single_image" },
      include: {
        versions: true,
        reviewPackages: true,
        mediaAssets: true,
        mediaRenders: true,
      },
    });

    expect(brief.requiredMedium).toBe("still_image");
    expect(brief.mediaAssets.some((a) => a.type === "slideshow_video")).toBe(
      false,
    );
    expect(brief.mediaRenders.length).toBe(0);
    expect(brief.versions.length).toBeGreaterThanOrEqual(1);
    expect(brief.reviewPackages.length).toBeGreaterThanOrEqual(1);
    expect(brief.status).toMatch(/awaiting_review|in_review|ready_for_zoho/);

    const version = brief.versions[0];
    await expect(
      assertContentVersionPublishable({
        contentBriefId: brief.id,
        contentVersionId: version.id,
        platform: brief.platform,
      }),
    ).rejects.toThrow(/approval/i);
  }, 180_000);

  it("keeps carousel as ordered images without MP4", async () => {
    const initiative = await createInitiative({
      name: `E2E carousel ${Date.now()}`,
      objective: "Encourage memory preservation",
      targetAudience: ["Adults 30-55"],
      primaryMessage: "Preserving stories is a meaningful gift.",
      platforms: ["instagram"],
      tones: ["warm"],
      callToAction: "Start at Celebr8.life",
      requestedDeliverables: {
        slideshowVideos: 0,
        imagePosts: 0,
        carouselPosts: 1,
        textPosts: 0,
      },
      strategyApprovalRequired: false,
      createdFrom: "api",
      idempotencyKey: `e2e-carousel:${Date.now()}`,
    });

    await runWorkerLoop({ maxJobs: 50, idleMs: 20 });

    const brief = await prisma.contentBrief.findFirstOrThrow({
      where: { initiativeId: initiative.id, contentType: "carousel" },
      include: {
        versions: true,
        mediaAssets: true,
        mediaRenders: true,
        reviewPackages: true,
      },
    });

    expect(brief.requiredMedium).toBe("carousel");
    expect(brief.convertCarouselToVideo).toBe(false);
    expect(brief.mediaAssets.some((a) => a.type === "slideshow_video")).toBe(
      false,
    );
    expect(brief.mediaRenders.length).toBe(0);
    const meta = JSON.parse(brief.versions[0].platformMetadataJson) as {
      carouselAssetIds?: string[];
    };
    expect(meta.carouselAssetIds?.length).toBeGreaterThanOrEqual(2);
    expect(brief.reviewPackages.length).toBeGreaterThanOrEqual(1);
  }, 180_000);
});
