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
import {
  saveMediaBuffer,
} from "@/lib/media/storage";
import { featureFlags } from "@/lib/config/featureFlags";
import { validateBrandSafety } from "@/lib/workflow/brandSafety";
import { PLATFORM_DEFAULTS } from "@/lib/workflow/platforms";
import { prepareContentMedia } from "@/lib/media/prepareContentMedia";
import {
  contentTypeFromRequiredMedium,
  parseRequiredMedium,
  shouldRenderSlideshow,
} from "@/lib/media/requiredMedium";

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
  const requiredMediumHint = parseRequiredMedium(
    "requiredMedium" in brief ? brief.requiredMedium : undefined,
    brief.contentType,
  );
  // Prefer explicit contentType; requiredMedium tracks the publishable medium.
  const contentType =
    brief.contentType === "single_image" ||
    brief.contentType === "carousel" ||
    brief.contentType === "text_post" ||
    brief.contentType === "slideshow_video"
      ? brief.contentType
      : contentTypeFromRequiredMedium(requiredMediumHint);
  const convertCarouselToVideo = Boolean(
    "convertCarouselToVideo" in brief && brief.convertCarouselToVideo,
  );

  const created = await prisma.contentBrief.create({
    data: {
      initiativeId,
      campaignStrategyId: strategyId,
      campaignPillarId: brief.campaignPillarId,
      contentType,
      requiredMedium: parseRequiredMedium(
        "requiredMedium" in brief ? brief.requiredMedium : undefined,
        contentType,
      ),
      convertCarouselToVideo,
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
  } else if (
    brief.contentType === "single_image" ||
    brief.contentType === "carousel"
  ) {
    // Persist as a 1–N slide slideshow so the media pipeline can generate
    // real images. Still/carousel stay images unless convertCarouselToVideo.
    const platformDefaults =
      PLATFORM_DEFAULTS[
        brief.platform as keyof typeof PLATFORM_DEFAULTS
      ] ?? PLATFORM_DEFAULTS.instagram;

    const slideSpecs =
      brief.contentType === "carousel" && brief.carouselSlides?.length
        ? brief.carouselSlides.map((s, idx) => ({
            slideNumber: idx + 1,
            purpose: `Carousel ${idx + 1}`,
            imagePrompt: s.imagePrompt,
            overlayText: s.overlayText,
          }))
        : [
            {
              slideNumber: 1,
              purpose: "Hero image",
              imagePrompt: brief.imagePrompt,
              overlayText: brief.overlayText,
            },
          ];

    const slideshow = await prisma.slideshowSpecification.create({
      data: {
        contentBriefId: created.id,
        aspectRatio: platformDefaults.slideshowAspectRatio,
        width: platformDefaults.width,
        height: platformDefaults.height,
        durationSeconds: slideSpecs.length * 4,
        visualStyleJson: JSON.stringify({
          style: "lifestyle photography",
          consistencyPrompt: brief.imagePrompt,
        }),
        characterReferencesJson: "[]",
        voiceoverJson: "{}",
        musicJson: "{}",
      },
    });

    for (const slide of slideSpecs) {
      await prisma.slide.create({
        data: {
          slideshowSpecificationId: slideshow.id,
          slideNumber: slide.slideNumber,
          purpose: slide.purpose,
          imagePrompt: slide.imagePrompt,
          negativePrompt: brief.negativePrompt,
          overlayText: slide.overlayText,
          durationSeconds: 4,
          motionEffect: "slow_zoom_in",
          transitionEffect: "crossfade",
          characterReferenceIdsJson: "[]",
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
  const concurrency = Math.max(
    1,
    Number(process.env.IMAGE_GENERATION_MAX_CONCURRENCY ?? "3") || 3,
  );
  const budgetMs = Math.max(
    15_000,
    Number(process.env.PIPELINE_BUDGET_MS ?? "50000") || 50_000,
  );
  const startedAt = Date.now();

  console.info(
    JSON.stringify({
      event: "media_generation_started",
      contentBriefId,
      initiativeId: brief.initiativeId,
      slideCount: brief.slideshow.slides.length,
      concurrency,
      provider: provider.name,
    }),
  );

  // Clear sticky generating/failed from prior killed attempts so retries can proceed.
  await prisma.slide.updateMany({
    where: {
      slideshowSpecificationId: brief.slideshow.id,
      generationStatus: { in: ["generating", "failed"] },
    },
    data: { generationStatus: "pending", errorMessage: null },
  });
  // Interrupted compose should retry from generated raw (not re-image).
  await prisma.slide.updateMany({
    where: {
      slideshowSpecificationId: brief.slideshow.id,
      generationStatus: "composing",
    },
    data: { generationStatus: "generated", errorMessage: null },
  });

  const slides = await prisma.slide.findMany({
    where: { slideshowSpecificationId: brief.slideshow.id },
    orderBy: { slideNumber: "asc" },
  });
  for (let i = 0; i < slides.length; i += concurrency) {
    if (Date.now() - startedAt > budgetMs) {
      // Resume via another job hop — do not leave work unfinished silently.
      await enqueueJob({
        type: "GENERATE_CONTENT_PIPELINE",
        initiativeId: brief.initiativeId,
        payload: { contentBriefId },
        idempotencyKey: `pipeline:${contentBriefId}:resume:${Date.now()}`,
      });
      console.info(
        JSON.stringify({
          event: "media_generation_budget_requeue",
          contentBriefId,
          processedThrough: i,
          elapsedMs: Date.now() - startedAt,
        }),
      );
      return;
    }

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
        try {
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
            data: { generationStatus: "generating", errorMessage: null },
          });

          console.info(
            JSON.stringify({
              event: "image_provider_request_started",
              contentBriefId,
              slideId: slide.id,
              slideNumber: slide.slideNumber,
              provider: provider.name,
            }),
          );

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

          console.info(
            JSON.stringify({
              event: "image_provider_response_received",
              contentBriefId,
              slideId: slide.id,
              bytes: image.buffer.byteLength,
            }),
          );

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
              publicUrl: saved.publicUrl,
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
              errorMessage: null,
            },
          });

          console.info(
            JSON.stringify({
              event: "image_persisted",
              contentBriefId,
              slideId: slide.id,
              assetId: asset.id,
              publicUrlHost: (() => {
                try {
                  return new URL(saved.publicUrl).host;
                } catch {
                  return "local";
                }
              })(),
            }),
          );

          await writeAuditEvent({
            eventType: "slide.image_generated",
            source: "worker",
            initiativeId: brief.initiativeId,
            contentBriefId,
            metadata: { slideId: slide.id, provider: image.provider },
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          await prisma.slide.update({
            where: { id: slide.id },
            data: {
              generationStatus: "failed",
              errorMessage: message.slice(0, 500),
            },
          });
          console.error(
            JSON.stringify({
              event: "image_generation_failed",
              contentBriefId,
              slideId: slide.id,
              error: message.slice(0, 300),
            }),
          );
          throw error;
        }
      }),
    );
  }

  await transitionContent(contentBriefId, "composing_slides");
  const refreshed = await prisma.slide.findMany({
    where: { slideshowSpecificationId: brief.slideshow.id },
    orderBy: { slideNumber: "asc" },
  });

  for (const slide of refreshed) {
    const currentAsset = slide.currentMediaAssetId
      ? await prisma.mediaAsset.findUnique({
          where: { id: slide.currentMediaAssetId },
        })
      : null;
    if (!currentAsset) throw new Error(`Missing media asset for slide ${slide.id}`);

    // Idempotent retry: do not re-compose an already-ready composed slide.
    if (
      slide.generationStatus === "ready" &&
      currentAsset.type === "composed_slide" &&
      currentAsset.status === "ready"
    ) {
      continue;
    }

    const rawBuffer = await (
      await import("@/lib/media/storage")
    ).readMediaAssetBytes(currentAsset);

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

    const composeKey = `compose:${contentBriefId}:${slide.id}:${currentAsset.id}`;
    const existingComposed = await prisma.mediaAsset.findUnique({
      where: { idempotencyKey: composeKey },
    });
    const composedAsset =
      existingComposed?.status === "ready"
        ? existingComposed
        : await prisma.mediaAsset.create({
            data: {
              initiativeId: brief.initiativeId,
              contentBriefId,
              slideId: slide.id,
              type: "composed_slide",
              storageKey: saved.storageKey,
              publicUrl: saved.publicUrl,
              mimeType: "image/png",
              width: brief.slideshow.width,
              height: brief.slideshow.height,
              fileSizeBytes: saved.fileSizeBytes,
              checksum: saved.checksum,
              status: "ready",
              metadataJson: JSON.stringify({
                overlayFitOk: composed.overlayFitOk,
              }),
              idempotencyKey: composeKey,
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

  // Route by required medium — still/carousel skip FFmpeg; only slideshow renders MP4.
  const medium = parseRequiredMedium(brief.requiredMedium, brief.contentType);
  const needsVideo = shouldRenderSlideshow({
    requiredMedium: medium,
    convertCarouselToVideo: brief.convertCarouselToVideo,
  });

  if (needsVideo) {
    await transitionContent(contentBriefId, "rendering");
  }

  const prepared = await prepareContentMedia(contentBriefId);

  const readySlides = brief.slideshow
    ? await prisma.slide.findMany({
        where: { slideshowSpecificationId: brief.slideshow.id },
        orderBy: { slideNumber: "asc" },
      })
    : [];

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
    throw new Error(
      `Brand safety blocked Zoho submission: ${safety.blocking.join("; ")}`,
    );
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
    payload: {
      kind: "assets_ready",
      initiativeId: brief.initiativeId,
      contentBriefId,
      requiredMedium: prepared.requiredMedium,
    },
    idempotencyKey: `slack:assets:${contentBriefId}`,
  });
}
