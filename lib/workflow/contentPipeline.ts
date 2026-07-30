import path from "path";
import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import {
  generateCampaignStrategy,
  generateContentBriefs,
  hashPrompt,
  HERMES_PROMPT_VERSION,
} from "@/lib/hermes/campaignPlanning";
import type { HermesCampaignStrategy, HermesContentBrief } from "@/lib/hermes/schemas";
import { assertContentTransition } from "@/lib/workflow/stateTransitions";
import { transitionInitiative } from "@/lib/workflow/initiativeService";
import { enqueueJob } from "@/lib/jobs/queue";
import { getImageGenerationProvider } from "@/lib/media/imageProviders";
import { composeSlide } from "@/lib/media/composeSlide";
import { renderSlideshow } from "@/lib/media/renderSlideshow";
import {
  buildLocalMediaUrl,
  mediaAbsolutePath,
  saveMediaBuffer,
} from "@/lib/media/storage";
import { featureFlags } from "@/lib/config/featureFlags";
import { validateBrandSafety } from "@/lib/workflow/brandSafety";

export async function runGenerateCampaignStrategy(
  initiativeId: string,
): Promise<void> {
  const initiative = await prisma.initiative.findUniqueOrThrow({
    where: { id: initiativeId },
  });

  const { strategy, raw, model } = await generateCampaignStrategy(initiative);

  await prisma.campaignStrategy.upsert({
    where: { initiativeId },
    create: {
      initiativeId,
      centralIdea: strategy.centralIdea,
      campaignNarrative: strategy.campaignNarrative,
      contentPillarsJson: JSON.stringify(strategy.contentPillars),
      visualDirectionJson: JSON.stringify(strategy.visualDirection),
      platformStrategyJson: JSON.stringify(strategy.platformStrategy),
      sequencingJson: JSON.stringify(strategy.sequencing ?? []),
      risksJson: JSON.stringify(strategy.risks ?? []),
      prohibitedClaimsJson: JSON.stringify(strategy.prohibitedClaims ?? []),
      requiredDisclaimersJson: JSON.stringify(strategy.requiredDisclaimers ?? []),
      suggestedInventoryJson: JSON.stringify(strategy.suggestedInventory ?? []),
      brandGuidance: strategy.brandGuidance,
      hermesModel: model,
      promptVersion: HERMES_PROMPT_VERSION,
      rawResponse: raw,
      status: initiative.strategyApprovalRequired
        ? "awaiting_approval"
        : "approved",
      approvedAt: initiative.strategyApprovalRequired ? null : new Date(),
    },
    update: {
      centralIdea: strategy.centralIdea,
      campaignNarrative: strategy.campaignNarrative,
      contentPillarsJson: JSON.stringify(strategy.contentPillars),
      visualDirectionJson: JSON.stringify(strategy.visualDirection),
      platformStrategyJson: JSON.stringify(strategy.platformStrategy),
      sequencingJson: JSON.stringify(strategy.sequencing ?? []),
      risksJson: JSON.stringify(strategy.risks ?? []),
      prohibitedClaimsJson: JSON.stringify(strategy.prohibitedClaims ?? []),
      requiredDisclaimersJson: JSON.stringify(strategy.requiredDisclaimers ?? []),
      suggestedInventoryJson: JSON.stringify(strategy.suggestedInventory ?? []),
      brandGuidance: strategy.brandGuidance,
      hermesModel: model,
      promptVersion: HERMES_PROMPT_VERSION,
      rawResponse: raw,
      status: initiative.strategyApprovalRequired
        ? "awaiting_approval"
        : "approved",
      approvedAt: initiative.strategyApprovalRequired ? null : new Date(),
    },
  });

  await writeAuditEvent({
    eventType: "strategy.generated",
    source: "worker",
    initiativeId,
    metadata: { model, promptVersion: HERMES_PROMPT_VERSION },
  });

  if (initiative.strategyApprovalRequired) {
    await transitionInitiative(initiativeId, "strategy_review", "worker");
    await enqueueJob({
      type: "SEND_SLACK_NOTIFICATION",
      initiativeId,
      payload: { kind: "strategy_ready", initiativeId },
      idempotencyKey: `slack:strategy_ready:${initiativeId}`,
    });
  } else {
    await enqueueJob({
      type: "GENERATE_CONTENT_BRIEFS",
      initiativeId,
      payload: { initiativeId },
      idempotencyKey: `briefs:${initiativeId}`,
    });
  }
}

export async function approveStrategy(
  initiativeId: string,
  actorUserId?: string,
): Promise<void> {
  const strategy = await prisma.campaignStrategy.findUniqueOrThrow({
    where: { initiativeId },
  });
  await prisma.campaignStrategy.update({
    where: { id: strategy.id },
    data: {
      status: "approved",
      approvedAt: new Date(),
      approvedByUserId: actorUserId,
    },
  });
  await writeAuditEvent({
    eventType: "strategy.approved",
    source: "web",
    initiativeId,
    actorUserId,
  });
  await enqueueJob({
    type: "GENERATE_CONTENT_BRIEFS",
    initiativeId,
    payload: { initiativeId },
    idempotencyKey: `briefs:${initiativeId}:approved`,
  });
}

export async function runGenerateContentBriefs(
  initiativeId: string,
): Promise<void> {
  const initiative = await prisma.initiative.findUniqueOrThrow({
    where: { id: initiativeId },
  });
  const strategyRow = await prisma.campaignStrategy.findUniqueOrThrow({
    where: { initiativeId },
  });

  const strategy: HermesCampaignStrategy = {
    centralIdea: strategyRow.centralIdea,
    campaignNarrative: strategyRow.campaignNarrative,
    contentPillars: JSON.parse(strategyRow.contentPillarsJson),
    visualDirection: JSON.parse(strategyRow.visualDirectionJson),
    platformStrategy: JSON.parse(strategyRow.platformStrategyJson),
    sequencing: JSON.parse(strategyRow.sequencingJson),
    risks: JSON.parse(strategyRow.risksJson),
    prohibitedClaims: JSON.parse(strategyRow.prohibitedClaimsJson),
    requiredDisclaimers: JSON.parse(strategyRow.requiredDisclaimersJson),
    brandGuidance: strategyRow.brandGuidance ?? undefined,
    suggestedInventory: JSON.parse(strategyRow.suggestedInventoryJson),
  };

  await transitionInitiative(initiativeId, "generating_content", "worker");

  const { briefs } = await generateContentBriefs(initiative, strategy);

  for (const brief of briefs) {
    await persistBrief(initiativeId, strategyRow.id, brief);
  }

  await writeAuditEvent({
    eventType: "briefs.generated",
    source: "worker",
    initiativeId,
    metadata: { count: briefs.length },
  });

  const created = await prisma.contentBrief.findMany({
    where: { initiativeId },
  });

  for (const brief of created) {
    if (brief.contentType === "text_post") {
      await createInitialVersion(brief.id, brief.caption, JSON.parse(brief.hashtagsJson));
      await transitionContent(brief.id, "ready_for_zoho");
      await enqueueJob({
        type: "SUBMIT_TO_ZOHO",
        initiativeId,
        payload: { contentBriefId: brief.id },
        idempotencyKey: `zoho:${brief.id}:v1`,
      });
      continue;
    }

    await transitionContent(brief.id, "queued");
    await enqueueJob({
      type: "GENERATE_CONTENT_PIPELINE",
      initiativeId,
      payload: { contentBriefId: brief.id },
      idempotencyKey: `pipeline:${brief.id}`,
    });
  }
}

async function persistBrief(
  initiativeId: string,
  strategyId: string,
  brief: HermesContentBrief,
) {
  const created = await prisma.contentBrief.create({
    data: {
      initiativeId,
      campaignStrategyId: strategyId,
      campaignPillarId: brief.campaignPillarId,
      contentType: brief.contentType,
      platform: brief.platform,
      title: brief.title,
      objective: brief.objective,
      targetAudience: brief.targetAudience,
      coreMessage: brief.coreMessage,
      callToAction: brief.callToAction,
      caption: brief.caption,
      hashtagsJson: JSON.stringify(brief.hashtags),
      status: "brief_created",
    },
  });

  if (brief.contentType === "slideshow_video") {
    const slideshow = await prisma.slideshowSpecification.create({
      data: {
        contentBriefId: created.id,
        aspectRatio: brief.aspectRatio,
        width: brief.width,
        height: brief.height,
        durationSeconds: brief.durationSeconds,
        visualStyleJson: JSON.stringify(brief.visualStyle),
        characterReferencesJson: JSON.stringify(brief.characterReferences ?? []),
        voiceoverJson: JSON.stringify({
          enabled: Boolean(brief.voiceoverScript),
          script: brief.voiceoverScript,
        }),
        musicJson: JSON.stringify({
          enabled: Boolean(brief.musicGuidance),
          mood: brief.musicGuidance,
        }),
      },
    });

    for (const slide of brief.slides) {
      await prisma.slide.create({
        data: {
          slideshowSpecificationId: slideshow.id,
          slideNumber: slide.slideNumber,
          purpose: slide.purpose,
          imagePrompt: slide.imagePrompt,
          negativePrompt: slide.negativePrompt,
          overlayText: slide.overlayText,
          durationSeconds: slide.durationSeconds,
          motionEffect: slide.motionEffect,
          transitionEffect: slide.transitionEffect,
          characterReferenceIdsJson: JSON.stringify(
            slide.characterReferenceIds ?? [],
          ),
          promptHash: hashPrompt(slide.imagePrompt),
          generationStatus: "pending",
        },
      });
    }
  }

  return created;
}

export async function transitionContent(
  contentBriefId: string,
  to: Parameters<typeof assertContentTransition>[1],
) {
  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: contentBriefId },
  });
  assertContentTransition(brief.status, to);
  return prisma.contentBrief.update({
    where: { id: contentBriefId },
    data: { status: to },
  });
}

async function createInitialVersion(
  contentBriefId: string,
  caption: string,
  hashtags: string[],
  renderedAssetId?: string,
  thumbnailAssetId?: string,
) {
  const version = await prisma.contentVersion.create({
    data: {
      contentBriefId,
      versionNumber: 1,
      caption,
      hashtagsJson: JSON.stringify(hashtags),
      platformMetadataJson: "{}",
      renderedAssetId,
      thumbnailAssetId,
      source: "initial_generation",
    },
  });
  await prisma.contentBrief.update({
    where: { id: contentBriefId },
    data: { currentVersionId: version.id },
  });
  return version;
}

export async function runContentPipeline(contentBriefId: string): Promise<void> {
  if (!featureFlags.imageGenerationEnabled()) {
    throw new Error("IMAGE_GENERATION_ENABLED is false");
  }

  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: contentBriefId },
    include: {
      slideshow: { include: { slides: { orderBy: { slideNumber: "asc" } } } },
      initiative: true,
    },
  });

  if (!brief.slideshow) {
    throw new Error("Content brief has no slideshow specification");
  }

  await transitionContent(contentBriefId, "generating_images");
  const provider = getImageGenerationProvider();
  const concurrency = Number(process.env.IMAGE_GENERATION_MAX_CONCURRENCY ?? "3");

  const slides = brief.slideshow.slides;
  for (let i = 0; i < slides.length; i += concurrency) {
    const batch = slides.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (slide) => {
        if (
          slide.generationStatus === "ready" ||
          slide.generationStatus === "generated"
        ) {
          return;
        }

        const idempotencyKey = `${brief.initiativeId}:${contentBriefId}:${slide.id}:v1:${slide.promptHash ?? hashPrompt(slide.imagePrompt)}`;
        const existing = await prisma.mediaAsset.findUnique({
          where: { idempotencyKey },
        });
        if (existing?.status === "ready") {
          await prisma.slide.update({
            where: { id: slide.id },
            data: {
              generationStatus: "generated",
              currentMediaAssetId: existing.id,
            },
          });
          return;
        }

        await prisma.slide.update({
          where: { id: slide.id },
          data: { generationStatus: "generating" },
        });

        const visual = JSON.parse(brief.slideshow!.visualStyleJson) as {
          consistencyPrompt?: string;
        };
        const fullPrompt = [
          `Campaign: ${brief.initiative.name}`,
          `Objective: ${brief.objective}`,
          `Audience: ${brief.targetAudience}`,
          `Primary message: ${brief.coreMessage}`,
          `Visual direction: ${visual.consistencyPrompt ?? ""}`,
          `Current slide: ${slide.imagePrompt}`,
          `Composition: ${brief.slideshow!.aspectRatio} ${brief.slideshow!.width}x${brief.slideshow!.height}. Leave safe negative space near the top for overlay text. Do not include words, captions, logos, buttons, watermarks, or interface labels.`,
          "Quality: Natural expressions, anatomically plausible hands, realistic lighting, professional social-campaign photography.",
        ].join("\n\n");

        const image = await provider.generateImage({
          prompt: fullPrompt,
          negativePrompt: slide.negativePrompt ?? undefined,
          width: brief.slideshow!.width,
          height: brief.slideshow!.height,
          idempotencyKey,
        });

        const saved = await saveMediaBuffer({
          initiativeId: brief.initiativeId,
          contentBriefId,
          filename: `slide-${slide.slideNumber}-raw.png`,
          buffer: image.buffer,
          mimeType: image.mimeType,
        });

        const asset = await prisma.mediaAsset.create({
          data: {
            initiativeId: brief.initiativeId,
            contentBriefId,
            slideId: slide.id,
            type: "raw_generated_image",
            provider: image.provider,
            providerAssetId: image.providerAssetId,
            prompt: fullPrompt,
            negativePrompt: slide.negativePrompt,
            model: image.model,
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

        await prisma.slide.update({
          where: { id: slide.id },
          data: {
            generationStatus: "generated",
            currentMediaAssetId: asset.id,
          },
        });

        await writeAuditEvent({
          eventType: "slide.image_generated",
          source: "worker",
          initiativeId: brief.initiativeId,
          contentBriefId,
          metadata: { slideId: slide.id, provider: image.provider },
        });
      }),
    );
  }

  await transitionContent(contentBriefId, "composing_slides");
  const refreshed = await prisma.slide.findMany({
    where: { slideshowSpecificationId: brief.slideshow.id },
    orderBy: { slideNumber: "asc" },
  });

  for (const slide of refreshed) {
    const rawAsset = slide.currentMediaAssetId
      ? await prisma.mediaAsset.findUnique({
          where: { id: slide.currentMediaAssetId },
        })
      : null;
    if (!rawAsset) throw new Error(`Missing raw asset for slide ${slide.id}`);

    const rawBuffer = await (
      await import("@/lib/media/storage")
    ).readMediaBuffer(rawAsset.storageKey);

    await prisma.slide.update({
      where: { id: slide.id },
      data: { generationStatus: "composing" },
    });

    const composed = await composeSlide({
      background: rawBuffer,
      width: brief.slideshow.width,
      height: brief.slideshow.height,
      overlayText: slide.overlayText ?? undefined,
      showBrandMark: true,
      cta: brief.callToAction ?? undefined,
    });

    const saved = await saveMediaBuffer({
      initiativeId: brief.initiativeId,
      contentBriefId,
      filename: `slide-${slide.slideNumber}-composed.png`,
      buffer: composed.buffer,
      mimeType: "image/png",
    });

    const composedAsset = await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId,
        slideId: slide.id,
        type: "composed_slide",
        storageKey: saved.storageKey,
        publicUrl: buildLocalMediaUrl(saved.storageKey),
        mimeType: "image/png",
        width: brief.slideshow.width,
        height: brief.slideshow.height,
        fileSizeBytes: saved.fileSizeBytes,
        checksum: saved.checksum,
        status: "ready",
        metadataJson: JSON.stringify({ overlayFitOk: composed.overlayFitOk }),
      },
    });

    await prisma.slide.update({
      where: { id: slide.id },
      data: {
        generationStatus: "ready",
        currentMediaAssetId: composedAsset.id,
      },
    });
  }

  if (!featureFlags.slideshowRenderingEnabled()) {
    throw new Error("SLIDESHOW_RENDERING_ENABLED is false");
  }

  await transitionContent(contentBriefId, "rendering");

  const readySlides = await prisma.slide.findMany({
    where: { slideshowSpecificationId: brief.slideshow.id },
    orderBy: { slideNumber: "asc" },
  });

  const renderInputs = [];
  for (const slide of readySlides) {
    const asset = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id: slide.currentMediaAssetId! },
    });
    renderInputs.push({
      imagePath: mediaAbsolutePath(asset.storageKey),
      durationSeconds: slide.durationSeconds,
      motionEffect: slide.motionEffect,
      transitionEffect: slide.transitionEffect,
      width: brief.slideshow.width,
      height: brief.slideshow.height,
    });
  }

  const outDir = path.join(
    process.cwd(),
    "data",
    "media",
    brief.initiativeId,
    contentBriefId,
  );
  const outputPath = path.join(outDir, "slideshow.mp4");
  const thumbnailPath = path.join(outDir, "thumbnail.jpg");

  const renderResult = await renderSlideshow({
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
    contentBriefId,
    filename: "slideshow.mp4",
    buffer: videoBuf,
    mimeType: "video/mp4",
  });
  const thumbSaved = await saveMediaBuffer({
    initiativeId: brief.initiativeId,
    contentBriefId,
    filename: "thumbnail.jpg",
    buffer: thumbBuf,
    mimeType: "image/jpeg",
  });

  const videoAsset = await prisma.mediaAsset.create({
    data: {
      initiativeId: brief.initiativeId,
      contentBriefId,
      type: "slideshow_video",
      storageKey: videoSaved.storageKey,
      publicUrl: buildLocalMediaUrl(videoSaved.storageKey),
      mimeType: "video/mp4",
      width: renderResult.width,
      height: renderResult.height,
      durationSeconds: renderResult.durationSeconds,
      fileSizeBytes: videoSaved.fileSizeBytes,
      checksum: videoSaved.checksum,
      status: "ready",
      metadataJson: JSON.stringify({ log: renderResult.log, usedFixture: renderResult.usedFixture }),
    },
  });

  const thumbAsset = await prisma.mediaAsset.create({
    data: {
      initiativeId: brief.initiativeId,
      contentBriefId,
      type: "thumbnail",
      storageKey: thumbSaved.storageKey,
      publicUrl: buildLocalMediaUrl(thumbSaved.storageKey),
      mimeType: "image/jpeg",
      fileSizeBytes: thumbSaved.fileSizeBytes,
      checksum: thumbSaved.checksum,
      status: "ready",
    },
  });

  await createInitialVersion(
    contentBriefId,
    brief.caption,
    JSON.parse(brief.hashtagsJson),
    videoAsset.id,
    thumbAsset.id,
  );

  const safety = validateBrandSafety({
    caption: brief.caption,
    overlayTexts: readySlides.map((s) => s.overlayText ?? ""),
    callToAction: brief.callToAction,
  });
  if (safety.blocking.length) {
    await prisma.contentBrief.update({
      where: { id: contentBriefId },
      data: {
        status: "failed",
        errorMessage: safety.blocking.join("; "),
      },
    });
    throw new Error(`Brand safety blocked Zoho submission: ${safety.blocking.join("; ")}`);
  }

  await transitionContent(contentBriefId, "ready_for_zoho");
  await enqueueJob({
    type: "SUBMIT_TO_ZOHO",
    initiativeId: brief.initiativeId,
    payload: { contentBriefId },
    idempotencyKey: `zoho:${contentBriefId}:v1`,
  });

  await enqueueJob({
    type: "SEND_SLACK_NOTIFICATION",
    initiativeId: brief.initiativeId,
    payload: { kind: "assets_ready", initiativeId: brief.initiativeId, contentBriefId },
    idempotencyKey: `slack:assets:${contentBriefId}`,
  });
}
