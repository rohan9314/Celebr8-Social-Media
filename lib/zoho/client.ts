import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { featureFlags } from "@/lib/config/featureFlags";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import { transitionContent } from "@/lib/workflow/contentPipeline";
import { enqueueJob } from "@/lib/jobs/queue";
import type { ZohoReviewMode } from "@/lib/workflow/platforms";

function tokenKey(): Buffer {
  const secret =
    process.env.ZOHO_TOKEN_ENCRYPTION_KEY ??
    process.env.HERMES_API_KEY ??
    "local-dev-only-zoho-token-key";
  return createHash("sha256").update(secret).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Invalid encrypted secret");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    tokenKey(),
    Buffer.from(ivB64, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export interface ZohoCapabilities {
  canCreateDraft: boolean;
  canNativeApproval: boolean;
  canUploadMedia: boolean;
  canSchedule: boolean;
  canWebhook: boolean;
  notes: string[];
}

export function discoverZohoCapabilities(): ZohoCapabilities {
  // Zoho Social public API surface varies by plan/region. We do not invent endpoints.
  // Prefer native approval when explicitly configured and mock/dev modes allow it.
  const mode = (process.env.ZOHO_REVIEW_MODE ??
    "zoho_draft_with_internal_approval") as ZohoReviewMode;
  const mock = featureFlags.useMockZoho();

  if (mock) {
    return {
      canCreateDraft: true,
      canNativeApproval: mode === "native_zoho_approval",
      canUploadMedia: true,
      canSchedule: true,
      canWebhook: false,
      notes: ["Mock Zoho enabled for local development"],
    };
  }

  const hasOAuth =
    Boolean(process.env.ZOHO_CLIENT_ID) &&
    Boolean(process.env.ZOHO_CLIENT_SECRET);

  return {
    canCreateDraft: hasOAuth,
    canNativeApproval: false, // not claimed without verified account-specific API support
    canUploadMedia: hasOAuth,
    canSchedule: hasOAuth,
    canWebhook: false,
    notes: [
      "Native Zoho Social approval APIs are account/plan dependent.",
      "Defaulting to zoho_draft_with_internal_approval until capability is confirmed.",
      hasOAuth
        ? "OAuth credentials present."
        : "Set ZOHO_CLIENT_ID/ZOHO_CLIENT_SECRET to enable live Zoho calls.",
    ],
  };
}

export function resolveReviewMode(): ZohoReviewMode {
  const configured = (process.env.ZOHO_REVIEW_MODE ??
    "zoho_draft_with_internal_approval") as ZohoReviewMode;
  const caps = discoverZohoCapabilities();
  if (configured === "native_zoho_approval" && !caps.canNativeApproval) {
    return "zoho_draft_with_internal_approval";
  }
  return configured;
}

export function getZohoAccountsDomain(): string {
  return process.env.ZOHO_ACCOUNTS_DOMAIN ?? "https://accounts.zoho.com";
}

export function getZohoApiDomain(): string {
  return process.env.ZOHO_API_DOMAIN ?? "https://www.zohoapis.com";
}

export async function createZohoAuthUrl(userId?: string): Promise<string> {
  const state = randomBytes(24).toString("hex");
  await prisma.zohoOAuthState.create({
    data: {
      state,
      userId,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  const params = new URLSearchParams({
    scope: process.env.ZOHO_OAUTH_SCOPES ?? "ZohoSocial.portals.ALL",
    client_id: process.env.ZOHO_CLIENT_ID ?? "",
    response_type: "code",
    access_type: "offline",
    redirect_uri: process.env.ZOHO_REDIRECT_URI ?? "",
    state,
  });
  return `${getZohoAccountsDomain()}/oauth/v2/auth?${params.toString()}`;
}

export async function handleZohoOAuthCallback(input: {
  code: string;
  state: string;
}): Promise<void> {
  const saved = await prisma.zohoOAuthState.findUnique({
    where: { state: input.state },
  });
  if (!saved || saved.expiresAt < new Date()) {
    throw new Error("Invalid or expired Zoho OAuth state");
  }
  await prisma.zohoOAuthState.delete({ where: { id: saved.id } });

  if (featureFlags.useMockZoho()) {
    await prisma.zohoConnection.upsert({
      where: { id: "mock-default" },
      create: {
        id: "mock-default",
        organizationId: "default",
        zohoRegion: "com",
        accountsDomain: getZohoAccountsDomain(),
        apiDomain: getZohoApiDomain(),
        portalId: process.env.ZOHO_SOCIAL_PORTAL_ID,
        brandId: process.env.ZOHO_SOCIAL_BRAND_ID,
        scopesJson: JSON.stringify(["mock"]),
        reviewMode: resolveReviewMode(),
        encryptedRefreshToken: encryptSecret("mock-refresh"),
        encryptedAccessToken: encryptSecret("mock-access"),
        accessTokenExpiresAt: new Date(Date.now() + 3600_000),
        status: "connected",
        connectedByUserId: saved.userId ?? undefined,
        capabilitiesJson: JSON.stringify(discoverZohoCapabilities()),
      },
      update: {
        status: "connected",
        encryptedRefreshToken: encryptSecret("mock-refresh"),
        encryptedAccessToken: encryptSecret("mock-access"),
        accessTokenExpiresAt: new Date(Date.now() + 3600_000),
        capabilitiesJson: JSON.stringify(discoverZohoCapabilities()),
        reviewMode: resolveReviewMode(),
      },
    });
    return;
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: process.env.ZOHO_CLIENT_ID ?? "",
    client_secret: process.env.ZOHO_CLIENT_SECRET ?? "",
    redirect_uri: process.env.ZOHO_REDIRECT_URI ?? "",
    code: input.code,
  });

  const res = await fetch(`${getZohoAccountsDomain()}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`Zoho token exchange failed: ${res.status}`);
  }
  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    api_domain?: string;
  };
  if (!json.refresh_token || !json.access_token) {
    throw new Error("Zoho token response missing tokens");
  }

  await prisma.zohoConnection.create({
    data: {
      organizationId: "default",
      zohoRegion: "com",
      accountsDomain: getZohoAccountsDomain(),
      apiDomain: json.api_domain ?? getZohoApiDomain(),
      portalId: process.env.ZOHO_SOCIAL_PORTAL_ID,
      brandId: process.env.ZOHO_SOCIAL_BRAND_ID,
      scopesJson: JSON.stringify(
        (process.env.ZOHO_OAUTH_SCOPES ?? "").split(",").filter(Boolean),
      ),
      reviewMode: resolveReviewMode(),
      encryptedRefreshToken: encryptSecret(json.refresh_token),
      encryptedAccessToken: encryptSecret(json.access_token),
      accessTokenExpiresAt: new Date(
        Date.now() + (json.expires_in ?? 3600) * 1000,
      ),
      status: "connected",
      connectedByUserId: saved.userId ?? undefined,
      capabilitiesJson: JSON.stringify(discoverZohoCapabilities()),
    },
  });

  await writeAuditEvent({
    eventType: "zoho.connected",
    source: "web",
    actorUserId: saved.userId ?? undefined,
    metadata: { reviewMode: resolveReviewMode() },
  });
}

export async function submitContentToZoho(contentBriefId: string): Promise<void> {
  if (!featureFlags.zohoSubmissionEnabled()) {
    throw new Error("ZOHO_SUBMISSION_ENABLED is false");
  }

  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: contentBriefId },
    include: {
      versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      initiative: true,
    },
  });
  const version = brief.versions[0];
  if (!version) throw new Error("No content version to submit");

  await transitionContent(contentBriefId, "submitting_to_zoho");

  const reviewMode = resolveReviewMode();
  const externalRequestId = `zoho-submit:${contentBriefId}:${version.id}`;

  const existing = await prisma.zohoReviewPackage.findUnique({
    where: { externalRequestId },
  });
  if (existing && existing.status !== "failed") {
    return;
  }

  let zohoDraftId: string | undefined;
  let zohoPostId: string | undefined;
  let zohoApprovalId: string | undefined;
  let zohoReviewUrl: string | undefined;

  if (featureFlags.useMockZoho() || !process.env.ZOHO_CLIENT_ID) {
    zohoDraftId = `mock-draft-${version.id}`;
    zohoPostId = `mock-post-${version.id}`;
    zohoReviewUrl = `${process.env.APP_BASE_URL ?? "http://localhost:3000"}/initiatives/${brief.initiativeId}/content/${contentBriefId}`;
    if (reviewMode === "native_zoho_approval") {
      zohoApprovalId = `mock-approval-${version.id}`;
    }
  } else {
    // Live Zoho Social draft creation is highly account-specific.
    // We store a review package and surface internal+Zoho portal links rather than inventing endpoints.
    zohoDraftId = `pending-live-${version.id}`;
    zohoReviewUrl =
      process.env.ZOHO_SOCIAL_PORTAL_URL ??
      "https://social.zoho.com/";
  }

  const mediaIds: string[] = [];
  try {
    const meta = JSON.parse(version.platformMetadataJson) as {
      requiredMedium?: string;
      carouselAssetIds?: string[];
      mediaKind?: string;
    };
    if (meta.carouselAssetIds?.length) {
      mediaIds.push(...meta.carouselAssetIds);
    }
  } catch {
    // ignore
  }
  if (!mediaIds.length) {
    if (version.renderedAssetId) mediaIds.push(version.renderedAssetId);
    if (
      version.thumbnailAssetId &&
      version.thumbnailAssetId !== version.renderedAssetId
    ) {
      mediaIds.push(version.thumbnailAssetId);
    }
  }

  const pkg = await prisma.zohoReviewPackage.create({
    data: {
      initiativeId: brief.initiativeId,
      contentBriefId,
      contentVersionId: version.id,
      platform: brief.platform,
      title: brief.title,
      campaignPillar: brief.campaignPillarId,
      objective: brief.objective,
      caption: version.caption,
      hashtagsJson: version.hashtagsJson,
      mediaAssetIdsJson: JSON.stringify(mediaIds),
      proposedPublishAt: brief.proposedPublishAt,
      zohoPortalId: process.env.ZOHO_SOCIAL_PORTAL_ID,
      zohoBrandId: process.env.ZOHO_SOCIAL_BRAND_ID,
      zohoDraftId,
      zohoPostId,
      zohoApprovalId,
      zohoReviewUrl,
      reviewMode,
      status: "awaiting_review",
      submittedAt: new Date(),
      externalRequestId,
    },
  });

  await transitionContent(contentBriefId, "awaiting_review");
  await prisma.initiative.update({
    where: { id: brief.initiativeId },
    data: { status: "content_review" },
  });

  await writeAuditEvent({
    eventType: "zoho.submitted",
    source: "worker",
    initiativeId: brief.initiativeId,
    contentBriefId,
    contentVersionId: version.id,
    metadata: {
      reviewPackageId: pkg.id,
      reviewMode,
      zohoDraftId,
      zohoReviewUrl,
    },
  });

  await enqueueJob({
    type: "SEND_SLACK_NOTIFICATION",
    initiativeId: brief.initiativeId,
    payload: {
      kind: "zoho_review_ready",
      initiativeId: brief.initiativeId,
      contentBriefId,
      reviewPackageId: pkg.id,
    },
    idempotencyKey: `slack:zoho:${pkg.id}`,
  });
}

export async function recordZohoDecision(input: {
  reviewPackageId: string;
  decision: "approved" | "approved_with_edits" | "changes_requested" | "rejected";
  actorExternalId?: string;
  actorDisplayName?: string;
  actorUserId?: string;
  comments?: string;
  source?: "zoho" | "web" | "slack";
}): Promise<void> {
  const pkg = await prisma.zohoReviewPackage.findUniqueOrThrow({
    where: { id: input.reviewPackageId },
  });

  await prisma.approvalEvent.create({
    data: {
      initiativeId: pkg.initiativeId,
      contentBriefId: pkg.contentBriefId,
      contentVersionId: pkg.contentVersionId,
      reviewPackageId: pkg.id,
      decision: input.decision,
      source: input.source ?? "zoho",
      actorUserId: input.actorUserId,
      actorExternalId: input.actorExternalId,
      actorDisplayName: input.actorDisplayName,
      comments: input.comments,
    },
  });

  await prisma.zohoReviewPackage.update({
    where: { id: pkg.id },
    data: {
      status: input.decision,
      reviewedAt: new Date(),
      reviewedBy: input.actorDisplayName ?? input.actorExternalId,
      lastSyncedAt: new Date(),
    },
  });

  if (input.decision === "approved" || input.decision === "approved_with_edits") {
    await transitionContent(pkg.contentBriefId, input.decision);
  } else if (input.decision === "changes_requested") {
    await transitionContent(pkg.contentBriefId, "changes_requested");
  } else if (input.decision === "rejected") {
    await transitionContent(pkg.contentBriefId, "rejected");
  }

  await writeAuditEvent({
    eventType: `approval.${input.decision}`,
    source: input.source ?? "zoho",
    initiativeId: pkg.initiativeId,
    contentBriefId: pkg.contentBriefId,
    contentVersionId: pkg.contentVersionId,
    actorUserId: input.actorUserId,
    actorExternalId: input.actorExternalId,
    metadata: { comments: input.comments },
  });

  await enqueueJob({
    type: "SEND_SLACK_NOTIFICATION",
    initiativeId: pkg.initiativeId,
    payload: {
      kind: "approval_update",
      initiativeId: pkg.initiativeId,
      contentBriefId: pkg.contentBriefId,
      decision: input.decision,
    },
    idempotencyKey: `slack:approval:${pkg.id}:${input.decision}`,
  });
}
