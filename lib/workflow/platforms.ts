export const WORKFLOW_PLATFORMS = [
  "instagram",
  "facebook",
  "linkedin",
  "tiktok",
  "youtube_shorts",
  "x",
  "pinterest",
] as const;

export type WorkflowPlatform = (typeof WORKFLOW_PLATFORMS)[number];

export type AspectRatio = "9:16" | "4:5" | "1:1" | "16:9" | "2:3";

export interface PlatformDefaults {
  slideshowAspectRatio: AspectRatio;
  width: number;
  height: number;
  minSlides: number;
  maxSlides: number;
  defaultDurationSeconds: number;
}

export const PLATFORM_DEFAULTS: Record<WorkflowPlatform, PlatformDefaults> = {
  instagram: {
    slideshowAspectRatio: "9:16",
    width: 1080,
    height: 1920,
    minSlides: 4,
    maxSlides: 10,
    defaultDurationSeconds: 20,
  },
  facebook: {
    slideshowAspectRatio: "4:5",
    width: 1080,
    height: 1350,
    minSlides: 4,
    maxSlides: 10,
    defaultDurationSeconds: 25,
  },
  linkedin: {
    slideshowAspectRatio: "1:1",
    width: 1080,
    height: 1080,
    minSlides: 4,
    maxSlides: 8,
    defaultDurationSeconds: 25,
  },
  tiktok: {
    slideshowAspectRatio: "9:16",
    width: 1080,
    height: 1920,
    minSlides: 5,
    maxSlides: 10,
    defaultDurationSeconds: 25,
  },
  youtube_shorts: {
    slideshowAspectRatio: "9:16",
    width: 1080,
    height: 1920,
    minSlides: 5,
    maxSlides: 12,
    defaultDurationSeconds: 30,
  },
  x: {
    slideshowAspectRatio: "16:9",
    width: 1920,
    height: 1080,
    minSlides: 3,
    maxSlides: 8,
    defaultDurationSeconds: 20,
  },
  pinterest: {
    slideshowAspectRatio: "2:3",
    width: 1000,
    height: 1500,
    minSlides: 4,
    maxSlides: 8,
    defaultDurationSeconds: 20,
  },
};

export interface RequestedDeliverables {
  slideshowVideos: number;
  imagePosts: number;
  carouselPosts: number;
  textPosts: number;
}

export const DEFAULT_DELIVERABLES: RequestedDeliverables = {
  slideshowVideos: 0,
  imagePosts: 0,
  carouselPosts: 0,
  textPosts: 0,
};

export type ZohoReviewMode =
  | "native_zoho_approval"
  | "zoho_draft_with_internal_approval"
  | "internal_approval_then_zoho_schedule";
