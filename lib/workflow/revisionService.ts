import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import { enqueueJob } from "@/lib/jobs/queue";
import { transitionContent } from "@/lib/workflow/contentPipeline";
import { hashPrompt } from "@/lib/hermes/campaignPlanning";
import { getImageGenerationProvider } from "@/lib/media/imageProviders";
import { composeSlide } from "@/lib/media/composeSlide";
import { renderSlideshow } from "@/lib/media/renderSlideshow";
import {
  buildLocalMediaUrl,
  mediaAbsolutePath,
  readMediaBuffer,
  saveMediaBuffer,
} from "@/lib/media/storage";
import path from "path";

export async function requestRevision(input: {
  contentBriefId: string;
  type:
    | "regenerate_slide"
    | "rewrite_caption"
    | "change_overlay_text"
    | "change_cta"
    | "reorder_slides"
    | "replace_asset"
    | "change_platform"
    | "change_schedule"
    | "general_revision";
  instruction: string;
  targetSlideId?: string;
  source: "zoho" | "slack" | "web";
  requestedByUserId?: string;
  requestedByExternalIdentity?: string;
}) {
  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: input.contentBriefId },
  });
  if (!brief.currentVersionId) {
    throw new Error("Content has no current version");
  }

  // Stale prior approvals for the current version when material revision starts
  await prisma.approvalEvent.updateMany({
    where: {
      contentBriefId: brief.id,
      contentVersionId: brief.currentVersionId,
      isStale: false,
    },
    data: { isStale: true },
  });

  const revision = await prisma.revisionRequest.create({
    data: {
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      contentVersionId: brief.currentVersionId,
      source: input.source,
      requestedByUserId: input.requestedByUserId,
      requestedByExternalIdentity: input.requestedByExternalIdentity,
      type: input.type,
      targetSlideId: input.targetSlideId,
      instruction: input.instruction,
      status: "pending",
    },
  });

  await transitionContent(brief.id, "changes_requested");
  await writeAuditEvent({
    eventType: "revision.requested",
    source: input.source,
    initiativeId: brief.initiativeId,
    contentBriefId: brief.id,
    contentVersionId: brief.currentVersionId,
    actorUserId: input.requestedByUserId,
    actorExternalId: input.requestedByExternalIdentity,
    metadata: { type: input.type, targetSlideId: input.targetSlideId },
  });

  await enqueueJob({
    type: "PROCESS_REVISION",
    initiativeId: brief.initiativeId,
    payload: { revisionRequestId: revision.id },
    idempotencyKey: `revision:${revision.id}`,
  });

  return revision;
}

export async function processRevision(revisionRequestId: string): Promise<void> {
  const revision = await prisma.revisionRequest.findUniqueOrThrow({
    where: { id: revisionRequestId },
  });
  await prisma.revisionRequest.update({
    where: { id: revision.id },
    data: { status: "processing" },
  });

  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: revision.contentBriefId },
    include: {
      slideshow: { include: { slides: { orderBy: { slideNumber: "asc" } } } },
      initiative: true,
      versions: { orderBy: { versionNumber: "desc" }, take: 1 },
    },
  });

  await transitionContent(brief.id, "regenerating");

  if (revision.type === "regenerate_slide") {
    if (!revision.targetSlideId || !brief.slideshow) {
      throw new Error("regenerate_slide requires targetSlideId and slideshow");
    }
    const slide = await prisma.slide.findUniqueOrThrow({
      where: { id: revision.targetSlideId },
    });

    // Only regenerate the targeted slide
    const newPrompt = `${slide.imagePrompt}\n\nRevision instruction: ${revision.instruction}`;
    const promptHash = hashPrompt(newPrompt);
    await prisma.slide.update({
      where: { id: slide.id },
      data: {
        imagePrompt: newPrompt,
        promptHash,
        generationStatus: "generating",
      },
    });

    const provider = getImageGenerationProvider();
    const idempotencyKey = `${brief.initiativeId}:${brief.id}:${slide.id}:rev:${promptHash}`;
    const image = await provider.generateImage({
      prompt: newPrompt,
      negativePrompt: slide.negativePrompt ?? undefined,
      width: brief.slideshow.width,
      height: brief.slideshow.height,
      idempotencyKey,
    });
    const saved = await saveMediaBuffer({
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      filename: `slide-${slide.slideNumber}-raw-rev.png`,
      buffer: image.buffer,
      mimeType: image.mimeType,
    });
    const rawAsset = await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId: brief.id,
        slideId: slide.id,
        type: "raw_generated_image",
        provider: image.provider,
        model: image.model,
        prompt: newPrompt,
        storageKey: saved.storageKey,
        publicUrl: buildLocalMediaUrl(saved.storageKey),
        mimeType: image.mimeType,
        width: image.width,
        height: image.height,
        fileSizeBytes: saved.fileSizeBytes,
        checksum: saved.checksum,
        status: "ready",
        idempotencyKey,
      },
    });

    const composed = await composeSlide({
      background: image.buffer,
      width: brief.slideshow.width,
      height: brief.slideshow.height,
      overlayText: slide.overlayText ?? undefined,
      showBrandMark: true,
      cta: brief.callToAction ?? undefined,
    });
    const composedSaved = await saveMediaBuffer({
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      filename: `slide-${slide.slideNumber}-composed-rev.png`,
      buffer: composed.buffer,
      mimeType: "image/png",
    });
    const composedAsset = await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId: brief.id,
        slideId: slide.id,
        type: "composed_slide",
        storageKey: composedSaved.storageKey,
        publicUrl: buildLocalMediaUrl(composedSaved.storageKey),
        mimeType: "image/png",
        width: brief.slideshow.width,
        height: brief.slideshow.height,
        fileSizeBytes: composedSaved.fileSizeBytes,
        checksum: composedSaved.checksum,
        status: "ready",
      },
    });

    await prisma.slide.update({
      where: { id: slide.id },
      data: {
        generationStatus: "ready",
        currentMediaAssetId: composedAsset.id,
      },
    });

    void rawAsset;

    // Rerender full slideshow using existing ready slides
    const slides = await prisma.slide.findMany({
      where: { slideshowSpecificationId: brief.slideshow.id },
      orderBy: { slideNumber: "asc" },
    });
    const renderInputs = [];
    for (const s of slides) {
      const asset = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: s.currentMediaAssetId! },
      });
      renderInputs.push({
        imagePath: mediaAbsolutePath(asset.storageKey),
        durationSeconds: s.durationSeconds,
        motionEffect: s.motionEffect,
        transitionEffect: s.transitionEffect,
        width: brief.slideshow.width,
        height: brief.slideshow.height,
      });
    }

    const outDir = path.join(
      process.cwd(),
      "data",
      "media",
      brief.initiativeId,
      brief.id,
    );
    const nextVersion = (brief.versions[0]?.versionNumber ?? 1) + 1;
    const outputPath = path.join(outDir, `slideshow-v${nextVersion}.mp4`);
    const thumbnailPath = path.join(outDir, `thumbnail-v${nextVersion}.jpg`);
    await renderSlideshow({
      slides: renderInputs,
      width: brief.slideshow.width,
      height: brief.slideshow.height,
      outputPath,
      thumbnailPath,
    });

    const fs = await import("fs/promises");
    const videoBuf = await fs.readFile(outputPath);
    const thumbBuf = await fs.readFile(thumbnailPath);
    const videoSaved = await saveMediaBuffer({
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      filename: `slideshow-v${nextVersion}.mp4`,
      buffer: videoBuf,
      mimeType: "video/mp4",
    });
    const thumbSaved = await saveMediaBuffer({
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      filename: `thumbnail-v${nextVersion}.jpg`,
      buffer: thumbBuf,
      mimeType: "image/jpeg",
    });
    const videoAsset = await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId: brief.id,
        type: "slideshow_video",
        storageKey: videoSaved.storageKey,
        publicUrl: buildLocalMediaUrl(videoSaved.storageKey),
        mimeType: "video/mp4",
        fileSizeBytes: videoSaved.fileSizeBytes,
        checksum: videoSaved.checksum,
        status: "ready",
      },
    });
    const thumbAsset = await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId: brief.id,
        type: "thumbnail",
        storageKey: thumbSaved.storageKey,
        publicUrl: buildLocalMediaUrl(thumbSaved.storageKey),
        mimeType: "image/jpeg",
        fileSizeBytes: thumbSaved.fileSizeBytes,
        checksum: thumbSaved.checksum,
        status: "ready",
      },
    });

    const version = await prisma.contentVersion.create({
      data: {
        contentBriefId: brief.id,
        versionNumber: nextVersion,
        caption: brief.caption,
        hashtagsJson: brief.hashtagsJson,
        renderedAssetId: videoAsset.id,
        thumbnailAssetId: thumbAsset.id,
        source: "regeneration",
      },
    });
    await prisma.contentBrief.update({
      where: { id: brief.id },
      data: { currentVersionId: version.id, caption: brief.caption },
    });

    await transitionContent(brief.id, "ready_for_zoho");
    await enqueueJob({
      type: "SUBMIT_TO_ZOHO",
      initiativeId: brief.initiativeId,
      payload: { contentBriefId: brief.id },
      idempotencyKey: `zoho:${brief.id}:v${nextVersion}`,
    });
  } else if (revision.type === "rewrite_caption") {
    const nextVersion = (brief.versions[0]?.versionNumber ?? 1) + 1;
    const caption = `${brief.caption}\n\n(${revision.instruction})`;
    const version = await prisma.contentVersion.create({
      data: {
        contentBriefId: brief.id,
        versionNumber: nextVersion,
        caption,
        hashtagsJson: brief.hashtagsJson,
        renderedAssetId: brief.versions[0]?.renderedAssetId,
        thumbnailAssetId: brief.versions[0]?.thumbnailAssetId,
        source: "ai_revision",
      },
    });
    await prisma.contentBrief.update({
      where: { id: brief.id },
      data: { currentVersionId: version.id, caption },
    });
    await transitionContent(brief.id, "ready_for_zoho");
    await enqueueJob({
      type: "SUBMIT_TO_ZOHO",
      initiativeId: brief.initiativeId,
      payload: { contentBriefId: brief.id },
      idempotencyKey: `zoho:${brief.id}:v${nextVersion}`,
    });
  } else {
    // General revision: re-queue full pipeline
    await enqueueJob({
      type: "GENERATE_CONTENT_PIPELINE",
      initiativeId: brief.initiativeId,
      payload: { contentBriefId: brief.id },
      idempotencyKey: `pipeline:${brief.id}:rev:${revision.id}`,
    });
  }

  await prisma.revisionRequest.update({
    where: { id: revision.id },
    data: { status: "completed", completedAt: new Date() },
  });

  void readMediaBuffer;
}
