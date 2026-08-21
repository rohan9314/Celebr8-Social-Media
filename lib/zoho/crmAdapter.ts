import {
  getAppBaseUrl,
  getZohoApiDomain,
  getZohoCrmFieldMap,
  getZohoCrmModuleApiName,
  mapLogicalStatusToZoho,
  mapZohoStatusToLogical,
} from "@/lib/zoho/config";
import type {
  ZohoReviewAdapter,
  ZohoReviewRecordInput,
  ZohoReviewRecordResult,
  ZohoReviewStatusResult,
} from "@/lib/zoho/types";

export type AccessTokenProvider = () => Promise<string>;

/**
 * Zoho CRM custom-module adapter.
 * Module API name + field API names come entirely from env config.
 */
export class CrmZohoReviewAdapter implements ZohoReviewAdapter {
  readonly name = "crm";

  constructor(private readonly getAccessToken: AccessTokenProvider) {}

  private modulePath(): string {
    return `${getZohoApiDomain()}/crm/v2/${encodeURIComponent(getZohoCrmModuleApiName())}`;
  }

  async createReviewRecord(
    input: ZohoReviewRecordInput,
  ): Promise<ZohoReviewRecordResult> {
    const fields = getZohoCrmFieldMap();
    const token = await this.getAccessToken();
    // Carousel: preserve order as a single URL field (primary first).
    const mediaUrlValue =
      input.mediaUrls.length > 1
        ? input.mediaUrls.join(" | ")
        : (input.mediaUrls[0] ?? "");
    const data: Record<string, string> = {
      [fields.initiativeName]: input.initiativeName.slice(0, 120),
      [fields.initiativeId]: input.initiativeId,
      [fields.postId]: input.contentBriefId,
      [fields.platform]: input.platform,
      [fields.caption]: input.caption.slice(0, 3000),
      [fields.mediaType]: input.mediaType,
      [fields.mediaUrl]: mediaUrlValue.slice(0, 2000),
      [fields.reviewStatus]: mapLogicalStatusToZoho("pending"),
    };
    if (fields.generationId && input.generationId) {
      data[fields.generationId] = input.generationId;
    }
    if (input.reviewerNotes && fields.reviewerNotes) {
      data[fields.reviewerNotes] = input.reviewerNotes;
    }

    const res = await fetch(this.modulePath(), {
      method: "POST",
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ data: [data] }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Zoho CRM create failed (${res.status}): ${body.slice(0, 400)}`,
      );
    }

    const json = (await res.json()) as {
      data?: Array<{ details?: { id?: string }; code?: string; message?: string }>;
    };
    const id = json.data?.[0]?.details?.id;
    if (!id) {
      throw new Error(
        `Zoho CRM create response missing record id: ${JSON.stringify(json).slice(0, 300)}`,
      );
    }

    return {
      externalRecordId: id,
      status: "pending",
      reviewUrl: `${getAppBaseUrl()}/initiatives/${input.initiativeId}/content/${input.contentBriefId}`,
      raw: json,
    };
  }

  async getReviewStatus(
    externalRecordId: string,
  ): Promise<ZohoReviewStatusResult | null> {
    const fields = getZohoCrmFieldMap();
    const token = await this.getAccessToken();
    const res = await fetch(
      `${this.modulePath()}/${encodeURIComponent(externalRecordId)}`,
      {
        headers: { Authorization: `Zoho-oauthtoken ${token}` },
      },
    );
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Zoho CRM get failed (${res.status}): ${body.slice(0, 400)}`,
      );
    }
    const json = (await res.json()) as {
      data?: Array<Record<string, unknown>>;
    };
    const row = json.data?.[0];
    if (!row) return null;
    const statusRaw = String(row[fields.reviewStatus] ?? "");
    const status = mapZohoStatusToLogical(statusRaw);
    if (!status) return null;
    return {
      externalRecordId,
      status,
      reviewerNotes: fields.reviewerNotes
        ? String(row[fields.reviewerNotes] ?? "") || undefined
        : undefined,
    };
  }
}
