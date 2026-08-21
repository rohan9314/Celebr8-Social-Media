import path from "path";
import fs from "fs/promises";
import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import { featureFlags } from "@/lib/config/featureFlags";
import {
  assertMediumImageCounts,
  parseRequiredMedium,
  shouldRenderSlideshow,
} from "@/lib/media/requiredMedium";
import {
  getRenderPlanGenerator,
  hashRenderPlan,
  type SlideshowRenderPlan,
} from "@/lib/media/renderPlan";
import { getSlideshowRenderer } from "@/lib/media/slideshowRenderer";
import {
  buildOrderedSlideshowSequence,
  defaultSlideDurationSeconds,
} from "@/lib/media/slideshowSequence";
import {
  saveMediaBuffer,
  materializeLocalMediaFile,
  isBlobStorageEnabled,
} from "@/lib/media/storage";
import type { MediaAsset, RequiredMedium } from "@/lib/generated/prisma";
import os from "os";

export interface PreparedContentMedia {
  requiredMedium: RequiredMedium;
  mediaAssets: MediaAsset[];
  renderedVideoAsset: MediaAsset | null;
  thumbnailAsset: MediaAsset | null;
  renderPlan: SlideshowRenderPlan | null;
  compatibilityWarnings: string[];
  versionId: string;
}

async function createOrUpdateVersion(input: {
  contentBriefId: string;
  caption: string;
  hashtags: string[];
  renderedAssetId?: string | null;
  thumbnailAssetId?: string | null;
  platformMetadata?: Record<string, unknown>;
}) {
  const existing = await prisma.contentVersion.findFirst({
    where: { contentBriefId: input.contentBriefId },
    orderBy: { versionNumber: "desc" },
  });
  const versionNumber = (existing?.versionNumber ?? 0) + 1;
  const version = await prisma.contentVersion.create({
    data: {
      contentBriefId: input.contentBriefId,
      versionNumber,
      caption: input.caption,
      hashtagsJson: JSON.stringify(input.hashtags),
      platformMetadataJson: JSON.stringify(input.platformMetadata ?? {}),
      renderedAssetId: input.renderedAssetId ?? undefined,
      thumbnailAssetId: input.thumbnailAssetId ?? undefined,
      source: versionNumber === 1 ? "initial_generation" : "regeneration",
    },
  });
  await prisma.contentBrief.update({
    where: { id: input.contentBriefId },
    data: { currentVersionId: version.id },
  });
  return version;
}

/**
 * Central media router. Call after images exist (generated + composed).
 * Never regenerates images. Never converts still → video silently.
 */
export async function prepareContentMedia(
  contentBriefId: string,
): Promise<PreparedContentMedia> {
  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: contentBriefId },
    include: {
      slideshow: { include: { slides: { orderBy: { slideNumber: "asc" } } } },
      mediaAssets: { where: { status: "ready" }, orderBy: { createdAt: "asc" } },
    },
  });

  const requiredMedium = parseRequiredMedium(
    brief.requiredMedium,
    brief.contentType,
  );
  const convertCarouselToVideo = brief.convertCarouselToVideo;
  const warnings: string[] = [];

  if (requiredMedium === "text_only") {
    const version = await createOrUpdateVersion({
      contentBriefId,
      caption: brief.caption,
      hashtags: JSON.parse(brief.hashtagsJson) as string[],
      platformMetadata: { requiredMedium },
    });
    return {
      requiredMedium,
      mediaAssets: [],
      renderedVideoAsset: null,
      thumbnailAsset: null,
      renderPlan: null,
      compatibilityWarnings: warnings,
      versionId: version.id,
    };
  }

  const composedFromSlides =
    brief.slideshow?.slides
      .map((slide) => {
        if (!slide.currentMediaAssetId) return null;
        return brief.mediaAssets.find(
          (a) =>
            a.id === slide.currentMediaAssetId && a.type === "composed_slide",
        );
      })
      .filter((a): a is NonNullable<typeof a> => Boolean(a)) ?? [];

  const composed =
    composedFromSlides.length > 0
      ? composedFromSlides
      : brief.mediaAssets
          .filter((a) => a.type === "composed_slide")
          .sort((a, b) => {
            const sa = brief.slideshow?.slides.find((s) => s.id === a.slideId);
            const sb = brief.slideshow?.slides.find((s) => s.id === b.slideId);
            return (sa?.slideNumber ?? 0) - (sb?.slideNumber ?? 0);
          });

  // Deduplicate by slideId (prefer currentMediaAssetId path above).
  const seenSlides = new Set<string>();
  const uniqueComposed = composed.filter((asset) => {
    const key = asset.slideId ?? asset.id;
    if (seenSlides.has(key)) return false;
    seenSlides.add(key);
    return true;
  });

  assertMediumImageCounts({
    requiredMedium,
    imageCount: uniqueComposed.length,
    convertCarouselToVideo,
  });

  // --- still image ---
  if (requiredMedium === "still_image") {
    const image = uniqueComposed[0];
    const version = await createOrUpdateVersion({
      contentBriefId,
      caption: brief.caption,
      hashtags: JSON.parse(brief.hashtagsJson) as string[],
      renderedAssetId: image.id,
      thumbnailAssetId: image.id,
      platformMetadata: { requiredMedium, mediaKind: "still_image" },
    });
    await writeAuditEvent({
      eventType: "media.prepared",
      source: "worker",
      initiativeId: brief.initiativeId,
      contentBriefId,
      contentVersionId: version.id,
      metadata: { requiredMedium, assetId: image.id },
    });
    return {
      requiredMedium,
      mediaAssets: [image],
      renderedVideoAsset: null,
      thumbnailAsset: image,
      renderPlan: null,
      compatibilityWarnings: warnings,
      versionId: version.id,
    };
  }

  // --- carousel (no MP4 unless explicit flag) ---
  if (requiredMedium === "carousel" && !convertCarouselToVideo) {
    const version = await createOrUpdateVersion({
      contentBriefId,
      caption: brief.caption,
      hashtags: JSON.parse(brief.hashtagsJson) as string[],
      renderedAssetId: uniqueComposed[0]?.id,
      thumbnailAssetId: uniqueComposed[0]?.id,
      platformMetadata: {
        requiredMedium,
        mediaKind: "carousel",
        carouselAssetIds: uniqueComposed.map((a) => a.id),
      },
    });
    await writeAuditEvent({
      eventType: "media.prepared",
      source: "worker",
      initiativeId: brief.initiativeId,
      contentBriefId,
      contentVersionId: version.id,
      metadata: {
        requiredMedium,
        assetIds: uniqueComposed.map((a) => a.id),
      },
    });
    return {
      requiredMedium,
      mediaAssets: uniqueComposed,
      renderedVideoAsset: null,
      thumbnailAsset: uniqueComposed[0] ?? null,
      renderPlan: null,
      compatibilityWarnings: warnings,
      versionId: version.id,
    };
  }

  // --- slideshow video ---
  if (!shouldRenderSlideshow({ requiredMedium, convertCarouselToVideo })) {
    throw new Error(`Unexpected medium for slideshow path: ${requiredMedium}`);
  }
  if (!featureFlags.slideshowRenderingEnabled()) {
    throw new Error("SLIDESHOW_RENDERING_ENABLED is false");
  }
  if (!brief.slideshow?.slides?.length) {
    throw new Error("slideshow_video brief has no planned slides");
  }

  // Wait for ALL planned slides: fail closed if any image is missing.
  const orderedSlides = await buildOrderedSlideshowSequence({
    expectedSlides: brief.slideshow.slides.map((s) => ({
      id: s.id,
      slideNumber: s.slideNumber,
      currentMediaAssetId: s.currentMediaAssetId,
      durationSeconds:
        s.durationSeconds > 0
          ? s.durationSeconds
          : defaultSlideDurationSeconds(),
      motionEffect: s.motionEffect,
      transitionEffect: s.transitionEffect,
      overlayText: s.overlayText,
      generationStatus: s.generationStatus,
    })),
    composedAssets: uniqueComposed,
  });

  console.info(
    JSON.stringify({
      event: "slideshow_sequence_ready",
      initiativeId: brief.initiativeId,
      contentBriefId,
      expectedSlideCount: brief.slideshow.slides.length,
      receivedSlideCount: orderedSlides.length,
      sceneIndexes: orderedSlides.map((s) => s.sceneIndex),
      slideNumbers: orderedSlides.map((s) => s.slideNumber),
    }),
  );

  const width = brief.slideshow.width ?? 1080;
  const height = brief.slideshow.height ?? 1920;
  const planInput = {
    contentId: contentBriefId,
    width,
    height,
    slides: orderedSlides.map((s) => ({
      imageAssetId: s.imageAssetId,
      order: s.slideNumber,
      durationSeconds: s.durationSeconds,
      motionEffect: s.motionEffect,
      transitionEffect: s.transitionEffect,
      overlayText: s.overlayText,
    })),
  };

  const generator = getRenderPlanGenerator();
  const plan = await generator.createRenderPlan(planInput);
  const planHash = hashRenderPlan(plan);
  const renderKey = `${contentBriefId}:${planHash}`;

  const existingRender = await prisma.mediaRender.findUnique({
    where: { renderKey },
  });
  if (existingRender?.status === "completed" && existingRender.outputAssetId) {
    const video = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id: existingRender.outputAssetId },
    });
    const thumb = existingRender.thumbnailAssetId
      ? await prisma.mediaAsset.findUnique({
          where: { id: existingRender.thumbnailAssetId },
        })
      : null;
    const version = await createOrUpdateVersion({
      contentBriefId,
      caption: brief.caption,
      hashtags: JSON.parse(brief.hashtagsJson) as string[],
      renderedAssetId: video.id,
      thumbnailAssetId: thumb?.id ?? video.id,
      platformMetadata: {
        requiredMedium: "slideshow_video",
        mediaKind: "slideshow_video",
        primaryAssetType: "video/mp4",
        reusedRenderKey: renderKey,
      },
    });
    console.info(
      JSON.stringify({
        event: "slideshow_render_reused",
        initiativeId: brief.initiativeId,
        contentBriefId,
        renderKey,
        videoAssetId: video.id,
      }),
    );
    return {
      requiredMedium: "slideshow_video",
      mediaAssets: orderedSlides.map(
        (s) => uniqueComposed.find((a) => a.id === s.imageAssetId)!,
      ),
      renderedVideoAsset: video,
      thumbnailAsset: thumb,
      renderPlan: plan,
      compatibilityWarnings: warnings,
      versionId: version.id,
    };
  }

  const storedPlan = await prisma.storedRenderPlan.upsert({
    where: {
      contentBriefId_planHash: { contentBriefId, planHash },
    },
    create: {
      contentBriefId,
      provider: process.env.RENDER_PLAN_PROVIDER ?? "deterministic",
      planJson: JSON.stringify(plan),
      planHash,
    },
    update: {
      planJson: JSON.stringify(plan),
      provider: process.env.RENDER_PLAN_PROVIDER ?? "deterministic",
    },
  });

  const mediaRender = await prisma.mediaRender.upsert({
    where: { renderKey },
    create: {
      contentBriefId,
      renderPlanId: storedPlan.id,
      renderer: process.env.SLIDESHOW_RENDERER ?? "ffmpeg",
      status: "rendering",
      renderKey,
      startedAt: new Date(),
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
    },
    update: {
      status: "rendering",
      startedAt: new Date(),
      errorMessage: null,
      errorCode: null,
    },
  });

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "celebr8-slideshow-"));
  const outputPath = path.join(workDir, `slideshow-${planHash}.mp4`);
  const thumbnailPath = path.join(workDir, `thumbnail-${planHash}.jpg`);

  // Materialize remote Blob URLs to local files for FFmpeg.
  const localByAssetId = new Map<string, string>();
  for (const ordered of orderedSlides) {
    const asset = uniqueComposed.find((a) => a.id === ordered.imageAssetId);
    if (!asset) {
      throw new Error(`Missing composed asset ${ordered.imageAssetId}`);
    }
    const localPath = await materializeLocalMediaFile({
      storageKey: asset.storageKey,
      publicUrl: asset.publicUrl,
      tmpDir: workDir,
      filename: `in-${String(ordered.sceneIndex).padStart(3, "0")}.png`,
    });
    localByAssetId.set(asset.id, localPath);
  }

  // Map plan → renderer strictly by sorted order + asset id; never by async/DB order.
  const byAssetId = new Map(
    orderedSlides.map((o) => [o.imageAssetId, o] as const),
  );
  const renderSlides = [...plan.slides]
    .sort((a, b) => a.order - b.order)
    .map((s, index) => {
      const ordered = byAssetId.get(s.imageAssetId);
      if (!ordered) {
        throw new Error(
          `Render plan references missing composed asset ${s.imageAssetId}`,
        );
      }
      if (ordered.sceneIndex !== index) {
        throw new Error(
          `Slide order mismatch: plan order ${index + 1} maps to sceneIndex ${ordered.sceneIndex}`,
        );
      }
      const imagePath = localByAssetId.get(s.imageAssetId);
      if (!imagePath) {
        throw new Error(`No local image path for asset ${s.imageAssetId}`);
      }
      return {
        slideId: ordered.slideId,
        imagePath,
        durationSeconds: s.durationSeconds,
        overlayText: s.overlayText,
        motionEffect: s.motionEffect,
        transitionEffect: s.transitionEffect,
        sceneIndex: ordered.sceneIndex,
      };
    });
  if (renderSlides.length !== orderedSlides.length) {
    throw new Error(
      `Render slide count ${renderSlides.length} != expected ${orderedSlides.length}`,
    );
  }

  console.info(
    JSON.stringify({
      event: "slideshow_stitch_started",
      initiativeId: brief.initiativeId,
      contentBriefId,
      slideCount: renderSlides.length,
      useBlob: isBlobStorageEnabled(),
      renderKey,
    }),
  );

  let renderResult;
  try {
    const renderer = getSlideshowRenderer();
    renderResult = await renderer.render({
      contentId: contentBriefId,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      slides: renderSlides,
      outputPath,
      thumbnailPath,
      logContext: {
        initiativeId: brief.initiativeId,
        contentBriefId,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.mediaRender.update({
      where: { id: mediaRender.id },
      data: {
        status: "failed",
        errorCode: "RENDER_FAILED",
        errorMessage: message.slice(0, 500),
        completedAt: new Date(),
      },
    });
    console.error(
      JSON.stringify({
        event: "slideshow_render_failed",
        initiativeId: brief.initiativeId,
        contentBriefId,
        renderKey,
        error: message,
      }),
    );
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }

  const videoBuf = await fs.readFile(renderResult.videoPath);
  const thumbBuf = await fs.readFile(renderResult.thumbnailPath);
  const videoSaved = await saveMediaBuffer({
    initiativeId: brief.initiativeId,
    contentBriefId,
    filename: `slideshow-${planHash}.mp4`,
    buffer: videoBuf,
    mimeType: "video/mp4",
  });
  const thumbSaved = await saveMediaBuffer({
    initiativeId: brief.initiativeId,
    contentBriefId,
    filename: `thumbnail-${planHash}.jpg`,
    buffer: thumbBuf,
    mimeType: "image/jpeg",
  });
  await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);

  console.info(
    JSON.stringify({
      event: "slideshow_stitch_completed",
      initiativeId: brief.initiativeId,
      contentBriefId,
      videoBytes: videoSaved.fileSizeBytes,
      durationSeconds: renderResult.durationSeconds,
    }),
  );

  const existingVideo = await prisma.mediaAsset.findFirst({
    where: { idempotencyKey: `render:${renderKey}` },
  });
  const videoAsset =
    existingVideo ??
    (await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId,
        type: "slideshow_video",
        storageKey: videoSaved.storageKey,
        publicUrl: videoSaved.publicUrl,
        mimeType: "video/mp4",
        width: renderResult.width,
        height: renderResult.height,
        durationSeconds: renderResult.durationSeconds,
        fileSizeBytes: videoSaved.fileSizeBytes,
        checksum: videoSaved.checksum,
        status: "ready",
        metadataJson: JSON.stringify({
          renderKey,
          planHash,
          usedFixture: renderResult.usedFixture,
          sceneIndexes: orderedSlides.map((s) => s.sceneIndex),
          log: renderResult.log,
        }),
        idempotencyKey: `render:${renderKey}`,
      },
    }));

  const existingThumb = await prisma.mediaAsset.findFirst({
    where: { idempotencyKey: `thumb:${renderKey}` },
  });
  const thumbAsset =
    existingThumb ??
    (await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId,
        type: "thumbnail",
        storageKey: thumbSaved.storageKey,
        publicUrl: thumbSaved.publicUrl,
        mimeType: "image/jpeg",
        fileSizeBytes: thumbSaved.fileSizeBytes,
        checksum: thumbSaved.checksum,
        status: "ready",
        idempotencyKey: `thumb:${renderKey}`,
      },
    }));

  await prisma.mediaRender.update({
    where: { id: mediaRender.id },
    data: {
      status: "completed",
      outputAssetId: videoAsset.id,
      thumbnailAssetId: thumbAsset.id,
      durationSeconds: renderResult.durationSeconds,
      completedAt: new Date(),
    },
  });

  const version = await createOrUpdateVersion({
    contentBriefId,
    caption: brief.caption,
    hashtags: JSON.parse(brief.hashtagsJson) as string[],
    renderedAssetId: videoAsset.id,
    thumbnailAssetId: thumbAsset.id,
    platformMetadata: {
      requiredMedium: "slideshow_video",
      mediaKind: "slideshow_video",
      primaryAssetType: "video/mp4",
      primaryMediaAssetId: videoAsset.id,
      sourceSlideAssetIds: orderedSlides.map((s) => s.imageAssetId),
      renderKey,
      planHash,
    },
  });

  await prisma.storedRenderPlan.update({
    where: { id: storedPlan.id },
    data: { contentVersionId: version.id },
  });
  await prisma.mediaRender.update({
    where: { id: mediaRender.id },
    data: { contentVersionId: version.id },
  });

  await writeAuditEvent({
    eventType: "media.prepared",
    source: "worker",
    initiativeId: brief.initiativeId,
    contentBriefId,
    contentVersionId: version.id,
    metadata: {
      requiredMedium: "slideshow_video",
      renderKey,
      videoAssetId: videoAsset.id,
      sceneCount: orderedSlides.length,
    },
  });

  console.info(
    JSON.stringify({
      event: "slideshow_mp4_ready",
      initiativeId: brief.initiativeId,
      contentBriefId,
      renderKey,
      videoAssetId: videoAsset.id,
      durationSeconds: renderResult.durationSeconds,
      outputKey: videoSaved.storageKey,
    }),
  );

  return {
    requiredMedium: "slideshow_video",
    mediaAssets: orderedSlides.map(
      (s) => uniqueComposed.find((a) => a.id === s.imageAssetId)!,
    ),
    renderedVideoAsset: videoAsset,
    thumbnailAsset: thumbAsset,
    renderPlan: plan,
    compatibilityWarnings: warnings,
    versionId: version.id,
  };
}
