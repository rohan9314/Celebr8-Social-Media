import { z } from "zod";
import { WORKFLOW_PLATFORMS } from "@/lib/workflow/platforms";

export const hermesSlideSchema = z.object({
  slideNumber: z.number().int().positive(),
  purpose: z.string().min(1),
  imagePrompt: z.string().min(10),
  negativePrompt: z.string().optional(),
  overlayText: z.string().optional(),
  durationSeconds: z.number().positive().max(15),
  motionEffect: z.enum([
    "slow_zoom_in",
    "slow_zoom_out",
    "pan_left_to_right",
    "pan_right_to_left",
    "pan_top_to_bottom",
    "pan_bottom_to_top",
    "none",
  ]),
  transitionEffect: z.enum(["crossfade", "fade", "dip_to_black", "none"]),
  characterReferenceIds: z.array(z.string()).optional(),
});

export const hermesSlideshowBriefSchema = z.object({
  contentType: z.literal("slideshow_video"),
  requiredMedium: z.literal("slideshow_video").optional(),
  platform: z.enum(WORKFLOW_PLATFORMS),
  title: z.string().min(1),
  objective: z.string().min(1),
  targetAudience: z.string().min(1),
  coreMessage: z.string().min(1),
  callToAction: z.string().optional(),
  caption: z.string().min(1),
  hashtags: z.array(z.string()),
  campaignPillarId: z.string().optional(),
  aspectRatio: z.enum(["9:16", "4:5", "1:1", "16:9", "2:3"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationSeconds: z.number().positive(),
  visualStyle: z.object({
    style: z.string(),
    lighting: z.string().optional(),
    colorMood: z.string().optional(),
    consistencyPrompt: z.string(),
  }),
  characterReferences: z
    .array(
      z.object({
        id: z.string(),
        canonicalDescription: z.string(),
      }),
    )
    .optional(),
  slides: z.array(hermesSlideSchema).min(3).max(12),
  voiceoverScript: z.string().optional(),
  musicGuidance: z.string().optional(),
});

export const hermesImageBriefSchema = z.object({
  contentType: z.enum(["single_image", "carousel"]),
  requiredMedium: z.enum(["still_image", "carousel"]).optional(),
  convertCarouselToVideo: z.boolean().optional(),
  platform: z.enum(WORKFLOW_PLATFORMS),
  title: z.string().min(1),
  objective: z.string().min(1),
  targetAudience: z.string().min(1),
  coreMessage: z.string().min(1),
  callToAction: z.string().optional(),
  caption: z.string().min(1),
  hashtags: z.array(z.string()),
  campaignPillarId: z.string().optional(),
  imagePrompt: z.string().min(10),
  negativePrompt: z.string().optional(),
  overlayText: z.string().optional(),
  carouselSlides: z
    .array(
      z.object({
        imagePrompt: z.string(),
        overlayText: z.string().optional(),
      }),
    )
    .optional(),
});

export const hermesTextBriefSchema = z.object({
  contentType: z.literal("text_post"),
  requiredMedium: z.literal("text_only").optional(),
  platform: z.enum(WORKFLOW_PLATFORMS),
  title: z.string().min(1),
  objective: z.string().min(1),
  targetAudience: z.string().min(1),
  coreMessage: z.string().min(1),
  callToAction: z.string().optional(),
  caption: z.string().min(1),
  hashtags: z.array(z.string()),
  campaignPillarId: z.string().optional(),
});

export const hermesContentBriefSchema = z.discriminatedUnion("contentType", [
  hermesSlideshowBriefSchema,
  hermesImageBriefSchema,
  hermesTextBriefSchema,
]);

export const hermesCampaignStrategySchema = z.object({
  centralIdea: z.string().min(1),
  campaignNarrative: z.string().min(1),
  contentPillars: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        objective: z.string().optional(),
      }),
    )
    .min(1)
    .transform((pillars) =>
      pillars.map((p, idx) => ({
        id: p.id?.trim() || `pillar-${idx + 1}`,
        name: (p.name ?? p.title ?? "Content pillar").trim() || "Content pillar",
        description:
          (p.description ?? p.objective ?? "Support the campaign message.").trim() ||
          "Support the campaign message.",
        objective:
          (p.objective ?? p.description ?? "Drive engagement and signups.").trim() ||
          "Drive engagement and signups.",
      })),
    ),
  visualDirection: z
    .object({
      style: z.string().optional(),
      lighting: z.string().optional(),
      colorMood: z.string().optional(),
      recurringSubjects: z.array(z.string()).optional(),
      consistencyPrompt: z.string().optional(),
    })
    .transform((v) => ({
      style: v.style?.trim() || "Realistic lifestyle photography",
      lighting: v.lighting,
      colorMood: v.colorMood,
      recurringSubjects: v.recurringSubjects,
      consistencyPrompt:
        v.consistencyPrompt?.trim() ||
        "Warm natural light, consistent characters and setting, no logos or readable text",
    })),
  platformStrategy: z
    .array(
      z.object({
        platform: z.string(),
        objective: z.string().optional(),
        recommendedFormats: z.array(z.string()).optional(),
        postingGuidance: z.string().optional(),
      }),
    )
    .optional()
    .default([])
    .transform((rows) =>
      rows
        .filter((row) =>
          (WORKFLOW_PLATFORMS as readonly string[]).includes(row.platform),
        )
        .map((row) => ({
          platform: row.platform as (typeof WORKFLOW_PLATFORMS)[number],
          objective: row.objective?.trim() || "Support campaign goals",
          recommendedFormats: row.recommendedFormats?.length
            ? row.recommendedFormats
            : ["slideshow_video", "single_image"],
          postingGuidance: row.postingGuidance,
        })),
    ),
  sequencing: z.array(z.string()).optional(),
  risks: z.array(z.string()).optional(),
  prohibitedClaims: z.array(z.string()).optional(),
  requiredDisclaimers: z.array(z.string()).optional(),
  brandGuidance: z.string().optional(),
  suggestedInventory: z.array(z.string()).optional(),
});

export const hermesContentBriefsResponseSchema = z.object({
  briefs: z.array(hermesContentBriefSchema).min(1),
});

export type HermesCampaignStrategy = z.infer<
  typeof hermesCampaignStrategySchema
>;
export type HermesContentBrief = z.infer<typeof hermesContentBriefSchema>;
export type HermesSlideshowBrief = z.infer<typeof hermesSlideshowBriefSchema>;

const FORBIDDEN_VIDEO_TERMS = [
  "text-to-video",
  "text to video",
  "ai-generated moving",
  "filmed footage",
  "continuous video scene",
  "animated actor",
  "runway gen",
  "sora video",
];

export function assertNoForbiddenVideoProposals(text: string): void {
  const lower = text.toLowerCase();
  for (const term of FORBIDDEN_VIDEO_TERMS) {
    if (lower.includes(term)) {
      throw new Error(
        `Hermes response proposed forbidden video approach: "${term}". All video must be image-based slideshows.`,
      );
    }
  }
}

export function assertOverlayTextNotInImagePrompt(prompt: string): void {
  const lower = prompt.toLowerCase();
  const banned = [
    "overlay text saying",
    "with caption",
    "write the words",
    "include the logo text",
    "hashtag on the image",
    "button that says",
  ];
  for (const phrase of banned) {
    if (lower.includes(phrase)) {
      throw new Error(
        `Image prompt must not request readable text overlays ("${phrase}"). Put text in overlayText.`,
      );
    }
  }
}
