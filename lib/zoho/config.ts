/**
 * Portable Zoho configuration.
 * Temporary personal Zoho and Celebr8/Steve Zoho must both work via env only.
 */

export type ZohoProduct = "crm" | "social" | "mock";

export type ReviewStatusLogical = "pending" | "approved" | "rejected";

export interface ZohoCrmFieldMap {
  initiativeName: string;
  initiativeId: string;
  postId: string;
  platform: string;
  caption: string;
  mediaType: string;
  mediaUrl: string;
  reviewStatus: string;
  reviewerNotes: string;
  generationId?: string;
}

export interface ZohoCrmStatusValues {
  pending: string;
  approved: string;
  rejected: string;
}

const DEFAULT_FIELD_MAP: ZohoCrmFieldMap = {
  initiativeName: "Name",
  initiativeId: "Initiative_ID",
  postId: "Post_ID",
  platform: "Platform",
  caption: "Caption",
  mediaType: "Media_Type",
  mediaUrl: "Media_URL",
  reviewStatus: "Review_Status",
  reviewerNotes: "Reviewer_Notes",
  generationId: "Generation_ID",
};

const DEFAULT_STATUS_VALUES: ZohoCrmStatusValues = {
  pending: "Pending Review",
  approved: "Approved",
  rejected: "Rejected",
};

function parseJsonEnv<T>(raw: string | undefined, fallback: T): T {
  if (!raw?.trim()) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch {
    throw new Error(`Invalid JSON in Zoho env config: ${raw.slice(0, 80)}`);
  }
}

export function getZohoProduct(): ZohoProduct {
  if (process.env.USE_MOCK_ZOHO === "true") return "mock";
  const raw = (process.env.ZOHO_PRODUCT ?? "crm").toLowerCase();
  if (raw === "social" || raw === "crm" || raw === "mock") return raw;
  return "crm";
}

/** Logical connection slot in DB — not a Zoho org id. Swap orgs by reconnecting OAuth. */
export function getZohoConnectionKey(): string {
  return process.env.ZOHO_CONNECTION_KEY ?? "default";
}

export function getZohoAccountsDomain(): string {
  return process.env.ZOHO_ACCOUNTS_DOMAIN ?? "https://accounts.zoho.com";
}

export function getZohoApiDomain(): string {
  return process.env.ZOHO_API_DOMAIN ?? "https://www.zohoapis.com";
}

export function getZohoRedirectUri(): string {
  return (
    process.env.ZOHO_REDIRECT_URI ??
    `${process.env.APP_BASE_URL ?? "http://localhost:3000"}/api/zoho/callback`
  );
}

/** Scopes that are not valid Zoho OAuth scopes (often confused with Google). */
const INVALID_ZOHO_SCOPES = new Set([
  "offline_access",
  "offline",
  "openid",
  "profile",
  "email",
]);

/**
 * Normalize Zoho OAuth scope list.
 * Refresh tokens are requested via access_type=offline on the auth URL — never as a scope.
 */
export function normalizeZohoOAuthScopes(raw: string): string {
  const parts = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !INVALID_ZOHO_SCOPES.has(s.toLowerCase()));
  // Deduplicate while preserving order
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const p of parts) {
    if (seen.has(p)) continue;
    seen.add(p);
    unique.push(p);
  }
  return unique.join(",");
}

export function getZohoOAuthScopes(): string {
  const product = getZohoProduct();
  const fromEnv = process.env.ZOHO_OAUTH_SCOPES?.trim();
  if (fromEnv) {
    const normalized = normalizeZohoOAuthScopes(fromEnv);
    if (normalized) return normalized;
  }
  if (product === "crm") {
    // Sufficient for create/get on custom Social Media Review records.
    // Refresh tokens: access_type=offline on the auth URL (not a scope).
    return "ZohoCRM.modules.ALL";
  }
  return "ZohoSocial.portals.ALL";
}

export function getZohoCrmModuleApiName(): string {
  return process.env.ZOHO_CRM_MODULE_API_NAME ?? "Social_Media_Reviews";
}

export function getZohoCrmFieldMap(): ZohoCrmFieldMap {
  return parseJsonEnv(
    process.env.ZOHO_CRM_FIELD_MAP,
    DEFAULT_FIELD_MAP,
  );
}

export function getZohoCrmStatusValues(): ZohoCrmStatusValues {
  return parseJsonEnv(
    process.env.ZOHO_CRM_STATUS_VALUES,
    DEFAULT_STATUS_VALUES,
  );
}

export function mapLogicalStatusToZoho(
  status: ReviewStatusLogical,
): string {
  return getZohoCrmStatusValues()[status];
}

export function mapZohoStatusToLogical(
  raw: string | null | undefined,
): ReviewStatusLogical | null {
  if (!raw) return null;
  const values = getZohoCrmStatusValues();
  const normalized = raw.trim().toLowerCase();
  if (normalized === values.pending.toLowerCase() || normalized === "pending") {
    return "pending";
  }
  if (
    normalized === values.approved.toLowerCase() ||
    normalized === "approved"
  ) {
    return "approved";
  }
  if (
    normalized === values.rejected.toLowerCase() ||
    normalized === "rejected"
  ) {
    return "rejected";
  }
  return null;
}

export function getAppBaseUrl(): string {
  return process.env.APP_BASE_URL ?? "http://localhost:3000";
}
