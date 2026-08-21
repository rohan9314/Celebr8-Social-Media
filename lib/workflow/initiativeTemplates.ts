import {
  CAMPAIGN_GOALS,
  CONTENT_THEMES,
  TARGET_AUDIENCES,
  TONE_OPTIONS,
  type CampaignGoal,
  type ContentTheme,
  type TargetAudience,
  type ToneOption,
} from "@/lib/types/socialContent";
import type { CreateInitiativeInput } from "@/lib/workflow/initiativeService";
import type { WorkflowPlatform } from "@/lib/workflow/platforms";

export interface InitiativeTypePreset {
  id: string;
  label: string;
  description: string;
  campaignGoal: CampaignGoal;
  targetAudience: TargetAudience;
  theme: ContentTheme;
  tone: ToneOption;
  primaryMessage: string;
  callToAction: string;
}

/** Named initiative types — same vocabulary as the legacy generator menus. */
export const INITIATIVE_TYPE_PRESETS: InitiativeTypePreset[] = [
  {
    id: "family-memories",
    label: "Family memories",
    description: "Reach families preserving stories of parents and grandparents.",
    campaignGoal: "Reach families preserving memories",
    targetAudience: "Families",
    theme: "Preserving memories",
    tone: "Warm and compassionate",
    primaryMessage:
      "Preserving someone's stories is one of the most meaningful gifts one can give.",
    callToAction: "Start preserving at Celebr8.life",
  },
  {
    id: "celebrating-loved-ones",
    label: "Celebrating loved ones",
    description: "Uplifting tributes and celebrations for people who matter.",
    campaignGoal: "Promote Celebr8.life generally",
    targetAudience: "Families",
    theme: "Celebrating loved ones",
    tone: "Hopeful and uplifting",
    primaryMessage:
      "Celebrate the people who shaped you — capture their voice, humor, and wisdom.",
    callToAction: "Create a celebration at Celebr8.life",
  },
  {
    id: "nonprofit-fundraising",
    label: "Nonprofit fundraising",
    description: "Help nonprofits raise support through shared memory campaigns.",
    campaignGoal: "Reach nonprofits interested in fundraising",
    targetAudience: "Nonprofits",
    theme: "Fundraising through shared memories",
    tone: "Community-centered",
    primaryMessage:
      "Shared stories turn supporters into advocates — and campaigns into community.",
    callToAction: "Partner with Celebr8.life",
  },
  {
    id: "funeral-homes",
    label: "Funeral & memorial partners",
    description: "Professional outreach for funeral homes and memorial services.",
    campaignGoal: "Reach funeral homes or memorial service providers",
    targetAudience: "Funeral homes",
    theme: "Digital tributes",
    tone: "Reflective and respectful",
    primaryMessage:
      "Offer families a lasting digital tribute that honors a life with care and dignity.",
    callToAction: "Learn about Celebr8.life for partners",
  },
  {
    id: "community-storytelling",
    label: "Community storytelling",
    description: "Connect organizations and neighbors through shared stories.",
    campaignGoal: "Promote community storytelling",
    targetAudience: "Community organizations",
    theme: "Community connection",
    tone: "Community-centered",
    primaryMessage:
      "Every community holds stories worth keeping — give them a place to live on.",
    callToAction: "Bring Celebr8.life to your community",
  },
  {
    id: "legacy-storytelling",
    label: "Legacy & storytelling",
    description: "Brand-forward campaign about legacy for donors and organizers.",
    campaignGoal: "Promote Celebr8.life generally",
    targetAudience: "Donors",
    theme: "Legacy and storytelling",
    tone: "Professional and trustworthy",
    primaryMessage:
      "Legacy is not a document — it is the stories people tell when you are gone.",
    callToAction: "Explore Celebr8.life",
  },
];

export const CREATE_FORM_GOALS = CAMPAIGN_GOALS;
export const CREATE_FORM_AUDIENCES = TARGET_AUDIENCES;
export const CREATE_FORM_THEMES = CONTENT_THEMES;
export const CREATE_FORM_TONES = TONE_OPTIONS;

export const CREATE_FORM_PLATFORMS: Array<{
  id: WorkflowPlatform;
  label: string;
}> = [
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "tiktok", label: "TikTok" },
  { id: "youtube_shorts", label: "YouTube Shorts" },
  { id: "pinterest", label: "Pinterest" },
];

export interface CreateInitiativeFormValues {
  presetId: string;
  campaignGoal: string;
  targetAudience: string;
  theme: string;
  tone: string;
  platforms: WorkflowPlatform[];
  /** How many slideshow videos to generate (each becomes real images + MP4). */
  slideshowCount: number;
  /** How many single-image posts to generate. */
  imagePostCount: number;
  notes?: string;
}

export function buildCreatePayload(
  values: CreateInitiativeFormValues,
): CreateInitiativeInput {
  const preset = INITIATIVE_TYPE_PRESETS.find((p) => p.id === values.presetId);
  const name = preset
    ? `${preset.label} campaign`
    : `${values.theme} — ${values.targetAudience}`;

  const objective = [
    values.campaignGoal,
    `Theme: ${values.theme}.`,
    values.notes?.trim() ? `Notes: ${values.notes.trim()}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const primaryMessage =
    preset?.primaryMessage ??
    `${values.theme} for ${values.targetAudience.toLowerCase()} — powered by Celebr8.life.`;

  const slideshowVideos = Math.max(1, Math.min(5, values.slideshowCount));
  const imagePosts = Math.max(0, Math.min(6, values.imagePostCount));

  return {
    name,
    objective,
    targetAudience: [values.targetAudience],
    primaryMessage,
    platforms: values.platforms.length
      ? values.platforms
      : (["instagram"] as WorkflowPlatform[]),
    tones: [values.tone],
    callToAction: preset?.callToAction ?? "Start at Celebr8.life",
    requestedDeliverables: {
      slideshowVideos,
      imagePosts,
      carouselPosts: 0,
      textPosts: 0,
    },
    specialInstructions: values.notes?.trim()
      ? [values.notes.trim()]
      : undefined,
    strategyApprovalRequired: false,
    createdFrom: "web",
    idempotencyKey: `web-create-${Date.now()}`,
  };
}

export function valuesFromPreset(presetId: string): Partial<CreateInitiativeFormValues> {
  const preset = INITIATIVE_TYPE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return {};
  return {
    presetId: preset.id,
    campaignGoal: preset.campaignGoal,
    targetAudience: preset.targetAudience,
    theme: preset.theme,
    tone: preset.tone,
  };
}
