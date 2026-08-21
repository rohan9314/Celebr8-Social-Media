import type { ReviewStatusLogical } from "@/lib/zoho/config";

export interface ZohoReviewRecordInput {
  initiativeId: string;
  initiativeName: string;
  contentBriefId: string;
  contentVersionId: string;
  platform: string;
  caption: string;
  mediaType: "still_image" | "carousel" | "slideshow_video" | "text_only" | string;
  /** Primary reviewable media URL(s). First entry is primary. */
  mediaUrls: string[];
  generationId?: string;
  reviewerNotes?: string;
}

export interface ZohoReviewRecordResult {
  externalRecordId: string;
  reviewUrl?: string;
  status: ReviewStatusLogical;
  raw?: unknown;
}

export interface ZohoReviewStatusResult {
  externalRecordId: string;
  status: ReviewStatusLogical;
  reviewerNotes?: string;
}

/**
 * Application-facing Zoho adapter.
 * Business logic must not call product-specific HTTP APIs directly.
 */
export interface ZohoReviewAdapter {
  readonly name: string;
  createReviewRecord(
    input: ZohoReviewRecordInput,
  ): Promise<ZohoReviewRecordResult>;
  getReviewStatus(
    externalRecordId: string,
  ): Promise<ZohoReviewStatusResult | null>;
}
