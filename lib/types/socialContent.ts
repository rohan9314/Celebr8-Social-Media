export type SocialPlatform =
  | "instagram"
  | "facebook"
  | "linkedin"
  | "tiktok"
  | "youtube_shorts"
  | "pinterest"
  | "blog"
  | "email";

export type CampaignGoal =
  | "Promote Celebr8.life generally"
  | "Reach families preserving memories"
  | "Reach nonprofits interested in fundraising"
  | "Reach funeral homes or memorial service providers"
  | "Promote community storytelling";

export type TargetAudience =
  | "Families"
  | "Nonprofits"
  | "Funeral homes"
  | "Community organizations"
  | "Donors"
  | "Event organizers";

export type ContentTheme =
  | "Preserving memories"
  | "Celebrating loved ones"
  | "Legacy and storytelling"
  | "Fundraising through shared memories"
  | "Community connection"
  | "Digital tributes";

export type ToneOption =
  | "Warm and compassionate"
  | "Hopeful and uplifting"
  | "Professional and trustworthy"
  | "Community-centered"
  | "Reflective and respectful";

export interface CampaignInput {
  campaignGoal: CampaignGoal | string;
  targetAudience: TargetAudience | string;
  theme: ContentTheme | string;
  tone: ToneOption | string;
  postsPerPlatform: number;
  notes?: string;
}

export interface SocialPost {
  platform: SocialPlatform;
  hook: string;
  copy: string;
  cta: string;
  hashtags: string[];
  suggestedVisual: string;
  toneLabel: string;
  targetAudience: string;
  campaignGoal: string;
}

export interface GeneratedCampaign {
  id: string;
  createdAt: string;
  input: CampaignInput;
  posts: SocialPost[];
  suggestedHashtags: string[];
  suggestedCtas: string[];
  provider: string;
}

export interface GenerateCampaignResult {
  campaign: GeneratedCampaign;
}

export const CAMPAIGN_GOALS: CampaignGoal[] = [
  "Promote Celebr8.life generally",
  "Reach families preserving memories",
  "Reach nonprofits interested in fundraising",
  "Reach funeral homes or memorial service providers",
  "Promote community storytelling",
];

export const TARGET_AUDIENCES: TargetAudience[] = [
  "Families",
  "Nonprofits",
  "Funeral homes",
  "Community organizations",
  "Donors",
  "Event organizers",
];

export const CONTENT_THEMES: ContentTheme[] = [
  "Preserving memories",
  "Celebrating loved ones",
  "Legacy and storytelling",
  "Fundraising through shared memories",
  "Community connection",
  "Digital tributes",
];

export const TONE_OPTIONS: ToneOption[] = [
  "Warm and compassionate",
  "Hopeful and uplifting",
  "Professional and trustworthy",
  "Community-centered",
  "Reflective and respectful",
];

export const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  youtube_shorts: "YouTube Shorts",
  pinterest: "Pinterest",
  blog: "Blog",
  email: "Email Newsletter",
};

export const PLATFORM_ORDER: SocialPlatform[] = [
  "instagram",
  "facebook",
  "linkedin",
  "tiktok",
  "youtube_shorts",
  "pinterest",
  "blog",
  "email",
];
