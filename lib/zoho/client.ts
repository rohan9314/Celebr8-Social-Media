import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { featureFlags } from "@/lib/config/featureFlags";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import { transitionContent } from "@/lib/workflow/contentPipeline";
import { enqueueJob } from "@/lib/jobs/queue";
import type { ZohoReviewMode } from "@/lib/workflow/platforms";
import {
  getZohoAccountsDomain,
  getZohoApiDomain,
  getZohoConnectionKey,
  getZohoCrmModuleApiName,
  getZohoOAuthScopes,
  getZohoProduct,
  getZohoRedirectUri,
} from "@/lib/zoho/config";
import { createZohoReviewAdapter } from "@/lib/zoho/adapter";
import { resolveReviewMediaUrls } from "@/lib/zoho/mediaUrls";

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
  product: string;
  notes: string[];
}

export function discoverZohoCapabilities(): ZohoCapabilities {
  const mode = (process.env.ZOHO_REVIEW_MODE ??
    "zoho_draft_with_internal_approval") as ZohoReviewMode;
  const product = getZohoProduct();
  const mock = product === "mock" || featureFlags.useMockZoho();

  if (mock) {
    return {
      canCreateDraft: true,
      canNativeApproval: false,
      canUploadMedia: false,
      canSchedule: false,
      canWebhook: false,
      product: "mock",
      notes: [
        "Mock Zoho enabled — no live API calls.",
        "Review Status field workflow (Pending / Approved / Rejected).",
      ],
    };
  }

  const hasOAuth =
    Boolean(process.env.ZOHO_CLIENT_ID) &&
    Boolean(process.env.ZOHO_CLIENT_SECRET);

  if (product === "crm") {
    return {
      canCreateDraft: hasOAuth,
      canNativeApproval: false,
      canUploadMedia: false,
      canSchedule: false,
      canWebhook: false,
      product: "crm",
      notes: [
        `CRM module API name: ${getZohoCrmModuleApiName()} (from ZOHO_CRM_MODULE_API_NAME).`,
        "Approval uses Review Status picklist (Pending Review / Approved / Rejected) — not native Zoho Approval Process.",
        "Media is linked by URL; binaries are not uploaded into Zoho.",
        hasOAuth
          ? "OAuth credentials present."
          : "Set ZOHO_CLIENT_ID/ZOHO_CLIENT_SECRET to enable live Zoho calls.",
      ],
    };
  }

  return {
    canCreateDraft: hasOAuth,
    canNativeApproval: false,
    canUploadMedia: hasOAuth,
    canSchedule: hasOAuth,
    canWebhook: false,
    product: "social",
    notes: [
      "Zoho Social live draft APIs are account/plan dependent.",
      "Prefer ZOHO_PRODUCT=crm with a custom Social Media Reviews module.",
      hasOAuth
        ? "OAuth credentials present."
        : "Set ZOHO_CLIENT_ID/ZOHO_CLIENT_SECRET to enable live Zoho calls.",
    ],
  };
}

export function resolveReviewMode(): ZohoReviewMode {
  const configured = (process.env.ZOHO_REVIEW_MODE ??
    "zoho_draft_with_internal_approval") as ZohoReviewMode;
  // Single approval system: Review Status field (or Celebr8 UI), not native Zoho Approval Process.
  if (configured === "native_zoho_approval") {
    return "zoho_draft_with_internal_approval";
  }
  return configured;
}

export { getZohoAccountsDomain, getZohoApiDomain };

export async function createZohoAuthUrl(userId?: string): Promise<string> {
  const clientId = process.env.ZOHO_CLIENT_ID;
  if (!clientId && !featureFlags.useMockZoho() && getZohoProduct() !== "mock") {
    throw new Error("ZOHO_CLIENT_ID is not configured");
  }
  const state = randomBytes(24).toString("hex");
  await prisma.zohoOAuthState.create({
    data: {
      state,
      userId,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  const params = new URLSearchParams({
    scope: getZohoOAuthScopes(),
    client_id: clientId ?? "mock",
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    redirect_uri: getZohoRedirectUri(),
    state,
  });
  return `${getZohoAccountsDomain()}/oauth/v2/auth?${params.toString()}`;
}

async function upsertConnection(data: {
  encryptedRefreshToken: string;
  encryptedAccessToken: string;
  accessTokenExpiresAt: Date;
  apiDomain: string;
  connectedByUserId?: string | null;
  scopesJson: string;
}): Promise<void> {
  const organizationId = getZohoConnectionKey();
  const existing = await prisma.zohoConnection.findFirst({
    where: { organizationId },
    orderBy: { updatedAt: "desc" },
  });
  const common = {
    zohoRegion: process.env.ZOHO_REGION ?? "com",
    accountsDomain: getZohoAccountsDomain(),
    apiDomain: data.apiDomain,
    portalId: process.env.ZOHO_SOCIAL_PORTAL_ID,
    brandId: process.env.ZOHO_SOCIAL_BRAND_ID,
    scopesJson: data.scopesJson,
    reviewMode: resolveReviewMode(),
    encryptedRefreshToken: data.encryptedRefreshToken,
    encryptedAccessToken: data.encryptedAccessToken,
    accessTokenExpiresAt: data.accessTokenExpiresAt,
    status: "connected" as const,
    connectedByUserId: data.connectedByUserId ?? undefined,
    capabilitiesJson: JSON.stringify(discoverZohoCapabilities()),
    lastError: null,
  };
  if (existing) {
    await prisma.zohoConnection.update({
      where: { id: existing.id },
      data: common,
    });
  } else {
    await prisma.zohoConnection.create({
      data: { organizationId, ...common },
    });
  }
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

  if (featureFlags.useMockZoho() || getZohoProduct() === "mock") {
    await upsertConnection({
      encryptedRefreshToken: encryptSecret("mock-refresh"),
      encryptedAccessToken: encryptSecret("mock-access"),
      accessTokenExpiresAt: new Date(Date.now() + 3600_000),
      apiDomain: getZohoApiDomain(),
      connectedByUserId: saved.userId,
      scopesJson: JSON.stringify(["mock"]),
    });
    return;
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: process.env.ZOHO_CLIENT_ID ?? "",
    client_secret: process.env.ZOHO_CLIENT_SECRET ?? "",
    redirect_uri: getZohoRedirectUri(),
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

  await upsertConnection({
    encryptedRefreshToken: encryptSecret(json.refresh_token),
    encryptedAccessToken: encryptSecret(json.access_token),
    accessTokenExpiresAt: new Date(
      Date.now() + (json.expires_in ?? 3600) * 1000,
    ),
    apiDomain: json.api_domain ?? getZohoApiDomain(),
    connectedByUserId: saved.userId,
    scopesJson: JSON.stringify(
      getZohoOAuthScopes().split(",").map((s) => s.trim()).filter(Boolean),
    ),
  });

  await writeAuditEvent({
    eventType: "zoho.connected",
    source: "web",
    actorUserId: saved.userId ?? undefined,
    metadata: {
      reviewMode: resolveReviewMode(),
      product: getZohoProduct(),
      connectionKey: getZohoConnectionKey(),
      // never log tokens
    },
  });
}

export async function getValidAccessToken(): Promise<string> {
  if (featureFlags.useMockZoho() || getZohoProduct() === "mock") {
    return "mock-access-token";
  }

  const connection = await prisma.zohoConnection.findFirst({
    where: { organizationId: getZohoConnectionKey(), status: "connected" },
    orderBy: { updatedAt: "desc" },
  });
  if (!connection?.encryptedRefreshToken) {
    throw new Error("Zoho is not connected — visit /api/zoho/connect");
  }

  const expiresAt = connection.accessTokenExpiresAt?.getTime() ?? 0;
  if (
    connection.encryptedAccessToken &&
    expiresAt > Date.now() + 60_000
  ) {
    return decryptSecret(connection.encryptedAccessToken);
  }

  const refreshToken = decryptSecret(connection.encryptedRefreshToken);
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: process.env.ZOHO_CLIENT_ID ?? "",
    client_secret: process.env.ZOHO_CLIENT_SECRET ?? "",
    refresh_token: refreshToken,
  });

  const res = await fetch(`${getZohoAccountsDomain()}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    await prisma.zohoConnection.update({
      where: { id: connection.id },
      data: {
        status: "needs_reauthorization",
        lastError: `Token refresh failed (${res.status})`,
      },
    });
    throw new Error(`Zoho token refresh failed: ${res.status}`);
  }

  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    api_domain?: string;
  };
  if (!json.access_token) {
    throw new Error("Zoho refresh response missing access_token");
  }

  await prisma.zohoConnection.update({
    where: { id: connection.id },
    data: {
      encryptedAccessToken: encryptSecret(json.access_token),
      accessTokenExpiresAt: new Date(
        Date.now() + (json.expires_in ?? 3600) * 1000,
      ),
      apiDomain: json.api_domain ?? connection.apiDomain,
      status: "connected",
      lastError: null,
    },
  });

  return json.access_token;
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

  const reviewMode = resolveReviewMode();
  const externalRequestId = `zoho-submit:${contentBriefId}:${version.id}`;

  const existing = await prisma.zohoReviewPackage.findUnique({
    where: { externalRequestId },
  });
  if (existing && existing.status !== "failed") {
    return;
  }

  const media = await resolveReviewMediaUrls({
    contentBriefId,
    contentVersionId: version.id,
    renderedAssetId: version.renderedAssetId,
    thumbnailAssetId: version.thumbnailAssetId,
    platformMetadataJson: version.platformMetadataJson,
    contentType: brief.contentType,
  });

  await transitionContent(contentBriefId, "submitting_to_zoho");

  const adapter = createZohoReviewAdapter(getValidAccessToken);
  let result;
  try {
    result = await adapter.createReviewRecord({
      initiativeId: brief.initiativeId,
      initiativeName: brief.initiative.name,
      contentBriefId,
      contentVersionId: version.id,
      platform: brief.platform,
      caption: version.caption,
      mediaType: media.mediaType,
      mediaUrls: media.mediaUrls,
      generationId: version.id,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (existing) {
      await prisma.zohoReviewPackage.update({
        where: { id: existing.id },
        data: { status: "failed", errorMessage: message },
      });
    } else {
      await prisma.zohoReviewPackage.create({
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
          mediaAssetIdsJson: JSON.stringify(media.mediaAssetIds),
          proposedPublishAt: brief.proposedPublishAt,
          reviewMode,
          status: "failed",
          errorMessage: message,
          externalRequestId,
        },
      });
    }
    await transitionContent(contentBriefId, "failed").catch(() => undefined);
    throw error;
  }

  const pkg = existing
    ? await prisma.zohoReviewPackage.update({
        where: { id: existing.id },
        data: {
          zohoDraftId: result.externalRecordId,
          zohoPostId: result.externalRecordId,
          zohoReviewUrl: result.reviewUrl,
          mediaAssetIdsJson: JSON.stringify(media.mediaAssetIds),
          status: "awaiting_review",
          submittedAt: new Date(),
          errorMessage: null,
          reviewMode,
        },
      })
    : await prisma.zohoReviewPackage.create({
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
          mediaAssetIdsJson: JSON.stringify(media.mediaAssetIds),
          proposedPublishAt: brief.proposedPublishAt,
          zohoPortalId: process.env.ZOHO_SOCIAL_PORTAL_ID,
          zohoBrandId: process.env.ZOHO_SOCIAL_BRAND_ID,
          zohoDraftId: result.externalRecordId,
          zohoPostId: result.externalRecordId,
          zohoReviewUrl: result.reviewUrl,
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
      product: getZohoProduct(),
      adapter: adapter.name,
      zohoRecordId: result.externalRecordId,
      mediaType: media.mediaType,
      mediaUrlCount: media.mediaUrls.length,
      // never log tokens or full media secrets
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

/**
 * Pull Approved/Rejected from Zoho CRM (or mock) into Celebr8.
 * Safe to run on a schedule; does not aggressively poll Social.
 */
export async function syncZohoReviewDecisions(): Promise<{
  checked: number;
  applied: number;
}> {
  if (!featureFlags.zohoStatusSyncEnabled()) {
    return { checked: 0, applied: 0 };
  }

  const pending = await prisma.zohoReviewPackage.findMany({
    where: {
      status: { in: ["awaiting_review", "in_review", "submitted"] },
      zohoDraftId: { not: null },
    },
    take: 50,
    orderBy: { updatedAt: "asc" },
  });

  if (!pending.length) return { checked: 0, applied: 0 };

  const adapter = createZohoReviewAdapter(getValidAccessToken);
  let applied = 0;

  for (const pkg of pending) {
    if (!pkg.zohoDraftId) continue;
    try {
      const remote = await adapter.getReviewStatus(pkg.zohoDraftId);
      await prisma.zohoReviewPackage.update({
        where: { id: pkg.id },
        data: { lastSyncedAt: new Date() },
      });
      if (!remote || remote.status === "pending") continue;

      if (remote.status === "approved") {
        await recordZohoDecision({
          reviewPackageId: pkg.id,
          decision: "approved",
          comments: remote.reviewerNotes,
          source: "zoho",
          actorDisplayName: "Zoho reviewer",
        });
        applied += 1;
      } else if (remote.status === "rejected") {
        await recordZohoDecision({
          reviewPackageId: pkg.id,
          decision: "rejected",
          comments: remote.reviewerNotes,
          source: "zoho",
          actorDisplayName: "Zoho reviewer",
        });
        applied += 1;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await prisma.zohoReviewPackage.update({
        where: { id: pkg.id },
        data: {
          lastSyncedAt: new Date(),
          errorMessage: `sync: ${message.slice(0, 400)}`,
        },
      });
    }
  }

  return { checked: pending.length, applied };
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

  // Idempotent: ignore duplicate terminal decisions
  if (
    (pkg.status === "approved" ||
      pkg.status === "approved_with_edits" ||
      pkg.status === "rejected") &&
    pkg.status === input.decision
  ) {
    return;
  }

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
