import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import { enqueueJob } from "@/lib/jobs/queue";
import { transitionContent } from "@/lib/workflow/contentPipeline";
import { hashPrompt } from "@/lib/hermes/campaignPlanning";
import { getImageGenerationProvider } from "@/lib/media/imageProviders";
import { composeSlide } from "@/lib/media/composeSlide";
import { prepareContentMedia } from "@/lib/media/prepareContentMedia";
import {
  parseRequiredMedium,
  shouldRenderSlideshow,
} from "@/lib/media/requiredMedium";
import {
  buildLocalMediaUrl,
  readMediaBuffer,
  saveMediaBuffer,
} from "@/lib/media/storage";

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
    await prisma.mediaAsset.create({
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

    const medium = parseRequiredMedium(brief.requiredMedium, brief.contentType);
    const needsVideo = shouldRenderSlideshow({
      requiredMedium: medium,
      convertCarouselToVideo: brief.convertCarouselToVideo,
    });
    if (needsVideo) {
      await transitionContent(brief.id, "rendering").catch(() => undefined);
    }

    // Conditional media router: still/carousel stay images; only slideshow → MP4.
    const prepared = await prepareContentMedia(brief.id);
    const nextVersion = (
      await prisma.contentVersion.findUniqueOrThrow({
        where: { id: prepared.versionId },
      })
    ).versionNumber;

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
