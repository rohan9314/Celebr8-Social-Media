import {
  getAppBaseUrl,
  getZohoApiDomain,
} from "@/lib/zoho/config";
import type {
  ZohoReviewAdapter,
  ZohoReviewRecordInput,
  ZohoReviewRecordResult,
  ZohoReviewStatusResult,
} from "@/lib/zoho/types";

/**
 * Legacy Zoho Social path: no invented Social draft APIs.
 * Stores a local review package with a portal URL; decisions sync via Celebr8 UI / CRM preferred.
 */
export class SocialZohoReviewAdapter implements ZohoReviewAdapter {
  readonly name = "social";

  async createReviewRecord(
    input: ZohoReviewRecordInput,
  ): Promise<ZohoReviewRecordResult> {
    const id = `social-pending-${input.contentVersionId}`;
    const portal =
      process.env.ZOHO_SOCIAL_PORTAL_URL ?? "https://social.zoho.com/";
    return {
      externalRecordId: id,
      status: "pending",
      reviewUrl:
        process.env.ZOHO_SOCIAL_PORTAL_URL ??
        `${getAppBaseUrl()}/initiatives/${input.initiativeId}/content/${input.contentBriefId}`,
      raw: {
        note: "Zoho Social live draft APIs are account-specific; use ZOHO_PRODUCT=crm for CRM review records.",
        apiDomain: getZohoApiDomain(),
        portal,
      },
    };
  }

  async getReviewStatus(
    _externalRecordId: string,
  ): Promise<ZohoReviewStatusResult | null> {
    // Social status polling is not implemented without verified account APIs.
    return null;
  }
}
