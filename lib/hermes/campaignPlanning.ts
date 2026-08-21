import { createHash } from "crypto";
import { getHermesWorkflowCompletionProvider } from "@/lib/llm/providerFactory";
import { extractJsonValue } from "@/lib/parseJson";
import { buildBrandContextBlock } from "@/lib/prompts/celebr8BrandPrompt";
import { featureFlags } from "@/lib/config/featureFlags";
import { PLATFORM_DEFAULTS } from "@/lib/workflow/platforms";
import {
  assertNoForbiddenVideoProposals,
  assertOverlayTextNotInImagePrompt,
  hermesCampaignStrategySchema,
  hermesContentBriefsResponseSchema,
  type HermesCampaignStrategy,
  type HermesContentBrief,
  type HermesSlideshowBrief,
} from "@/lib/hermes/schemas";
import type { Initiative } from "@/lib/generated/prisma";

export const HERMES_PROMPT_VERSION = "celebr8-slideshow-v1";

const SLIDESHOW_SYSTEM = `
You are the Celebr8.life campaign planning engine.

All proposed video content must be designed as an image-based slideshow.
Do not propose text-to-video generation, AI-generated moving footage, filmed
footage, animated actors, or continuous video scenes.

Every slideshow must consist of independently generated still images that can
be stitched together into an MP4.

For each slideshow, return:
- platform, aspect ratio, resolution, target duration
- ordered slides with purpose, image-generation prompt, negative prompt,
  overlay text, duration, motion effect, transition
- caption, call to action, hashtags

Do not ask an image model to render readable words, captions, logos, labels,
buttons, URLs, or hashtags. Put all intended text in overlayText.

Maintain visual consistency across slides. Reuse exact character descriptions,
clothing, settings, lighting, and visual style whenever the same person or
location appears in multiple slides.

Return valid structured JSON only.
`.trim();

function initiativeContext(initiative: Initiative): string {
  return JSON.stringify(
    {
      name: initiative.name,
      objective: initiative.objective,
      targetAudience: JSON.parse(initiative.targetAudienceJson),
      primaryMessage: initiative.primaryMessage,
      platforms: JSON.parse(initiative.platformsJson),
      campaignStartDate: initiative.campaignStartDate,
      campaignEndDate: initiative.campaignEndDate,
      tones: JSON.parse(initiative.tonesJson),
      callToAction: initiative.callToAction,
      requestedDeliverables: JSON.parse(initiative.requestedDeliverablesJson),
      sourceMaterials: JSON.parse(initiative.sourceMaterialsJson),
      specialInstructions: JSON.parse(initiative.specialInstructionsJson),
    },
    null,
    2,
  );
}

export function buildMockStrategy(initiative: Initiative): HermesCampaignStrategy {
  const platforms = JSON.parse(initiative.platformsJson) as string[];
  return {
    centralIdea: `Preserve meaningful stories for: ${initiative.name}`,
    campaignNarrative: `${initiative.primaryMessage} Framed for ${initiative.objective}.`,
    contentPillars: [
      {
        id: "pillar-memory",
        name: "Memory as a gift",
        description: "Position memory-keeping as a meaningful, hopeful act.",
        objective: "Drive emotional resonance and signups",
      },
      {
        id: "pillar-together",
        name: "Intergenerational connection",
        description: "Show families listening and sharing stories together.",
        objective: "Normalize Celebr8.life in family moments",
      },
    ],
    visualDirection: {
      style: "Realistic lifestyle photography",
      lighting: "Warm natural light",
      colorMood: "Cream, muted gold, Celebr8 teal accents",
      recurringSubjects: ["adult child", "aging parent", "kitchen table"],
      consistencyPrompt:
        "Same adult daughter and elderly mother, warm kitchen, soft daylight, teal/gold brand mood without logos or text",
    },
    platformStrategy: platforms.map((platform) => ({
      platform:
        platform as HermesCampaignStrategy["platformStrategy"][0]["platform"],
      objective: initiative.objective,
      recommendedFormats: ["slideshow_video", "single_image"],
      postingGuidance: "Lead with warmth; invite, never pressure.",
    })),
    sequencing: ["Awareness slideshow", "Story image posts", "CTA follow-ups"],
    risks: ["Avoid grief exploitation", "Avoid fabricated product claims"],
    prohibitedClaims: [
      "Guaranteed fundraising outcomes",
      "Medical or legal promises",
    ],
    requiredDisclaimers: [],
    brandGuidance: "Warm, hopeful, authentic Celebr8.life voice",
    suggestedInventory: [
      "Instagram slideshow",
      "Facebook slideshow",
      "LinkedIn text",
    ],
  };
}

export function buildMockBriefs(initiative: Initiative): HermesContentBrief[] {
  const platforms = JSON.parse(initiative.platformsJson) as string[];
  const deliverables = JSON.parse(initiative.requestedDeliverablesJson) as {
    slideshowVideos?: number;
    imagePosts?: number;
    carouselPosts?: number;
    textPosts?: number;
  };
  const briefs: HermesContentBrief[] = [];
  const slideshowCount =
    deliverables.slideshowVideos === undefined
      ? 1
      : Math.max(0, deliverables.slideshowVideos);
  const strategyVisual = buildMockStrategy(initiative).visualDirection;
  const audience = (
    JSON.parse(initiative.targetAudienceJson) as string[]
  ).join(", ");

  for (let i = 0; i < slideshowCount; i++) {
    const platform = (platforms[i % Math.max(platforms.length, 1)] ??
      "instagram") as HermesSlideshowBrief["platform"];
    const defaults = PLATFORM_DEFAULTS[platform] ?? PLATFORM_DEFAULTS.instagram;
    const slides = Array.from({ length: defaults.minSlides }, (_, idx) => ({
      slideNumber: idx + 1,
      purpose:
        idx === 0
          ? "Hook"
          : idx === defaults.minSlides - 1
            ? "CTA"
            : "Story beat",
      imagePrompt: `${strategyVisual.consistencyPrompt}. Slide ${idx + 1}: intimate multigenerational moment for ${platform}, leave negative space near top for overlay, no text or logos.`,
      negativePrompt: "text, watermark, logo, UI, distorted hands",
      overlayText:
        idx === 0
          ? "Their stories deserve a home."
          : idx === defaults.minSlides - 1
            ? initiative.callToAction ?? "Start preserving at Celebr8.life"
            : "Listen. Capture. Celebrate.",
      durationSeconds: 4,
      motionEffect: "slow_zoom_in" as const,
      transitionEffect: "crossfade" as const,
      characterReferenceIds: ["char-daughter", "char-mother"],
    }));

    briefs.push({
      contentType: "slideshow_video",
      requiredMedium: "slideshow_video",
      platform,
      title: `${initiative.name} — ${platform} slideshow ${i + 1}`,
      objective: initiative.objective,
      targetAudience: audience,
      coreMessage: initiative.primaryMessage,
      callToAction: initiative.callToAction ?? "Explore Celebr8.life",
      caption: `${initiative.primaryMessage}\n\nStart preserving the stories that matter.`,
      hashtags: ["#Celebr8Life", "#PreserveMemories", "#FamilyStories"],
      campaignPillarId: "pillar-memory",
      aspectRatio: defaults.slideshowAspectRatio,
      width: defaults.width,
      height: defaults.height,
      durationSeconds: defaults.defaultDurationSeconds,
      visualStyle: strategyVisual,
      characterReferences: [
        {
          id: "char-daughter",
          canonicalDescription:
            "Adult daughter, mid-30s, warm expression, soft sweater, natural makeup",
        },
        {
          id: "char-mother",
          canonicalDescription:
            "Elderly mother, silver hair, gentle smile, cozy cardigan",
        },
      ],
      slides,
    });
  }

  const imageCount = deliverables.imagePosts ?? 0;
  for (let i = 0; i < imageCount; i++) {
    const platform = (platforms[(slideshowCount + i) % Math.max(platforms.length, 1)] ??
      platforms[0] ??
      "instagram") as HermesSlideshowBrief["platform"];
    briefs.push({
      contentType: "single_image",
      requiredMedium: "still_image",
      convertCarouselToVideo: false,
      platform,
      title: `${initiative.name} — ${platform} image ${i + 1}`,
      objective: initiative.objective,
      targetAudience: audience,
      coreMessage: initiative.primaryMessage,
      callToAction: initiative.callToAction ?? "Explore Celebr8.life",
      caption: initiative.primaryMessage,
      hashtags: ["#Celebr8Life"],
      imagePrompt: `${strategyVisual.consistencyPrompt}. Warm lifestyle photo of family sharing stories, soft daylight, no text or logos`,
      negativePrompt: "text, watermark, logo, UI",
      overlayText: "Preserve what matters",
    });
  }

  const carouselCount = deliverables.carouselPosts ?? 0;
  for (let i = 0; i < carouselCount; i++) {
    const platform = (platforms[
      (slideshowCount + imageCount + i) % Math.max(platforms.length, 1)
    ] ??
      platforms[0] ??
      "instagram") as HermesSlideshowBrief["platform"];
    briefs.push({
      contentType: "carousel",
      requiredMedium: "carousel",
      convertCarouselToVideo: false,
      platform,
      title: `${initiative.name} — ${platform} carousel ${i + 1}`,
      objective: initiative.objective,
      targetAudience: audience,
      coreMessage: initiative.primaryMessage,
      callToAction: initiative.callToAction ?? "Explore Celebr8.life",
      caption: initiative.primaryMessage,
      hashtags: ["#Celebr8Life"],
      imagePrompt: `${strategyVisual.consistencyPrompt}. Carousel frame 1, soft daylight, no text`,
      overlayText: "Story one",
      carouselSlides: [
        {
          imagePrompt: `${strategyVisual.consistencyPrompt}. Carousel frame 1, no text`,
          overlayText: "Listen together",
        },
        {
          imagePrompt: `${strategyVisual.consistencyPrompt}. Carousel frame 2, no text`,
          overlayText: "Capture the moment",
        },
        {
          imagePrompt: `${strategyVisual.consistencyPrompt}. Carousel frame 3, no text`,
          overlayText: "Celebrate at Celebr8.life",
        },
      ],
    });
  }

  const textCount = deliverables.textPosts ?? 0;
  for (let i = 0; i < textCount; i++) {
    briefs.push({
      contentType: "text_post",
      requiredMedium: "text_only",
      platform: "linkedin",
      title: `${initiative.name} — LinkedIn ${i + 1}`,
      objective: initiative.objective,
      targetAudience: "Professionals supporting aging parents",
      coreMessage: initiative.primaryMessage,
      callToAction: "Learn more at Celebr8.life",
      caption: `${initiative.primaryMessage}\n\nMemory-keeping is a meaningful act of care.`,
      hashtags: ["#Celebr8Life", "#Legacy"],
    });
  }

  return briefs;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              `${label} timed out after ${Math.round(timeoutMs / 1000)}s`,
            ),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function completeJson(system: string, user: string): Promise<string> {
  const provider = getHermesWorkflowCompletionProvider();
  if (!provider) {
    throw new Error(
      "No completion provider configured. Set NOUS_API_KEY or USE_MOCK_HERMES=true.",
    );
  }
  const timeoutMs = Number(process.env.LLM_COMPLETION_TIMEOUT_MS ?? "90000");
  console.info(
    `[hermes] completion via ${provider.name} (timeout ${timeoutMs}ms)…`,
  );
  const started = Date.now();
  const result = await withTimeout(
    provider.complete({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.6,
      maxTokens: 12000,
      jsonMode: true,
    }),
    timeoutMs,
    `LLM completion (${provider.name})`,
  );
  console.info(
    `[hermes] completion ok via ${provider.name} in ${Date.now() - started}ms`,
  );
  return result.content;
}

export async function generateCampaignStrategy(
  initiative: Initiative,
): Promise<{ strategy: HermesCampaignStrategy; raw: string; model: string }> {
  if (featureFlags.useMockHermes()) {
    const strategy = buildMockStrategy(initiative);
    return {
      strategy,
      raw: JSON.stringify(strategy),
      model: "mock-hermes",
    };
  }

  const user = `
${buildBrandContextBlock()}

## Initiative
${initiativeContext(initiative)}

Return JSON matching the campaign strategy schema with centralIdea, campaignNarrative,
contentPillars (array of {id,name,description,objective}), visualDirection
({style,lighting,colorMood,consistencyPrompt}), platformStrategy, sequencing, risks,
prohibitedClaims, requiredDisclaimers, brandGuidance, suggestedInventory.
`.trim();

  try {
    const raw = await completeJson(SLIDESHOW_SYSTEM, user);
    assertNoForbiddenVideoProposals(raw);
    const parsed = extractJsonValue(raw);
    const strategy = hermesCampaignStrategySchema.parse(parsed);
    return { strategy, raw, model: process.env.NOUS_MODEL ?? "nous-portal" };
  } catch (error) {
    // Keep the product moving: fall back to a solid local strategy so images
    // and video still generate when the LLM returns incomplete JSON.
    console.warn(
      "[hermes] strategy generation failed; using fallback strategy:",
      error instanceof Error ? error.message : error,
    );
    const strategy = buildMockStrategy(initiative);
    return {
      strategy,
      raw: JSON.stringify({
        fallback: true,
        reason: error instanceof Error ? error.message : String(error),
        strategy,
      }),
      model: "fallback-after-llm-error",
    };
  }
}

export async function generateContentBriefs(
  initiative: Initiative,
  strategy: HermesCampaignStrategy,
): Promise<{ briefs: HermesContentBrief[]; raw: string }> {
  if (featureFlags.useMockHermes()) {
    const briefs = buildMockBriefs(initiative);
    return { briefs, raw: JSON.stringify({ briefs }) };
  }

  const user = `
${buildBrandContextBlock()}

## Initiative
${initiativeContext(initiative)}

## Approved / accepted campaign strategy
${JSON.stringify(strategy, null, 2)}

Generate content briefs matching requested deliverables.
Every video MUST be contentType "slideshow_video" with ordered still-image slides.
Return JSON: { "briefs": [ ... ] }
`.trim();

  try {
    const raw = await completeJson(SLIDESHOW_SYSTEM, user);
    assertNoForbiddenVideoProposals(raw);
    const parsed = extractJsonValue(raw);
    const validated = hermesContentBriefsResponseSchema.parse(parsed);

    for (const brief of validated.briefs) {
      if (brief.contentType === "slideshow_video") {
        for (const slide of brief.slides) {
          assertOverlayTextNotInImagePrompt(slide.imagePrompt);
        }
      }
      if (
        brief.contentType === "single_image" ||
        brief.contentType === "carousel"
      ) {
        assertOverlayTextNotInImagePrompt(brief.imagePrompt);
      }
    }

    return { briefs: validated.briefs, raw };
  } catch (error) {
    console.warn(
      "[hermes] brief generation failed; using fallback briefs:",
      error instanceof Error ? error.message : error,
    );
    const briefs = buildMockBriefs(initiative);
    return {
      briefs,
      raw: JSON.stringify({
        fallback: true,
        reason: error instanceof Error ? error.message : String(error),
        briefs,
      }),
    };
  }
}

export function hashPrompt(prompt: string): string {
  return createHash("sha256").update(prompt).digest("hex").slice(0, 16);
}
