import type {
  ZohoReviewAdapter,
  ZohoReviewRecordInput,
  ZohoReviewRecordResult,
  ZohoReviewStatusResult,
} from "@/lib/zoho/types";
import { getAppBaseUrl } from "@/lib/zoho/config";

/** Offline / unit-test / local-dev adapter — no live Zoho calls. */
export class MockZohoReviewAdapter implements ZohoReviewAdapter {
  readonly name = "mock";
  private readonly store = new Map<
    string,
    { status: "pending" | "approved" | "rejected"; notes?: string; input: ZohoReviewRecordInput }
  >();

  async createReviewRecord(
    input: ZohoReviewRecordInput,
  ): Promise<ZohoReviewRecordResult> {
    const id = `mock-crm-${input.contentVersionId}`;
    this.store.set(id, { status: "pending", input });
    return {
      externalRecordId: id,
      status: "pending",
      reviewUrl: `${getAppBaseUrl()}/initiatives/${input.initiativeId}/content/${input.contentBriefId}`,
    };
  }

  async getReviewStatus(
    externalRecordId: string,
  ): Promise<ZohoReviewStatusResult | null> {
    const row = this.store.get(externalRecordId);
    if (!row) return null;
    return {
      externalRecordId,
      status: row.status,
      reviewerNotes: row.notes,
    };
  }

  /** Test helper */
  setStatus(
    externalRecordId: string,
    status: "pending" | "approved" | "rejected",
    notes?: string,
  ) {
    const row = this.store.get(externalRecordId);
    if (row) this.store.set(externalRecordId, { ...row, status, notes });
  }
}
