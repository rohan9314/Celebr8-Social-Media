import { getZohoProduct } from "@/lib/zoho/config";
import { CrmZohoReviewAdapter } from "@/lib/zoho/crmAdapter";
import { MockZohoReviewAdapter } from "@/lib/zoho/mockAdapter";
import { SocialZohoReviewAdapter } from "@/lib/zoho/socialAdapter";
import type { ZohoReviewAdapter } from "@/lib/zoho/types";

let mockSingleton: MockZohoReviewAdapter | null = null;

export function getMockZohoAdapter(): MockZohoReviewAdapter {
  if (!mockSingleton) mockSingleton = new MockZohoReviewAdapter();
  return mockSingleton;
}

/** Reset mock store between tests. */
export function resetMockZohoAdapter(): void {
  mockSingleton = new MockZohoReviewAdapter();
}

export function createZohoReviewAdapter(
  getAccessToken: () => Promise<string>,
): ZohoReviewAdapter {
  const product = getZohoProduct();
  if (product === "mock") return getMockZohoAdapter();
  if (product === "social") return new SocialZohoReviewAdapter();
  return new CrmZohoReviewAdapter(getAccessToken);
}
