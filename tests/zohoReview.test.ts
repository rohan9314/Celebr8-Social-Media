import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import {
  getZohoCrmFieldMap,
  getZohoCrmModuleApiName,
  getZohoOAuthScopes,
  getZohoProduct,
  mapLogicalStatusToZoho,
  mapZohoStatusToLogical,
} from "@/lib/zoho/config";
import {
  createZohoReviewAdapter,
  resetMockZohoAdapter,
  getMockZohoAdapter,
} from "@/lib/zoho/adapter";
import {
  encryptSecret,
  decryptSecret,
  handleZohoOAuthCallback,
  recordZohoDecision,
  submitContentToZoho,
  syncZohoReviewDecisions,
  createZohoAuthUrl,
} from "@/lib/zoho/client";
import { resolveReviewMediaUrls } from "@/lib/zoho/mediaUrls";
import { scheduleApprovedContent } from "@/lib/workflow/publishing";
import { assertContentVersionPublishable } from "@/lib/workflow/approvalGuard";

async function seedBrief(input: {
  name: string;
  contentType: "single_image" | "carousel" | "slideshow_video";
  status: string;
  initiativeStatus?: string;
}) {
  const initiative = await prisma.initiative.create({
    data: {
      name: input.name,
      objective: "o",
      primaryMessage: "m",
      targetAudienceJson: "[]",
      platformsJson: '["instagram"]',
      tonesJson: "[]",
      requestedDeliverablesJson: "{}",
      status: (input.initiativeStatus ?? "draft") as "draft",
    },
  });
  const strategy = await prisma.campaignStrategy.create({
    data: {
      initiativeId: initiative.id,
      centralIdea: "idea",
      campaignNarrative: "narrative",
      status: "approved",
    },
  });
  const brief = await prisma.contentBrief.create({
    data: {
      initiativeId: initiative.id,
      campaignStrategyId: strategy.id,
      title: input.name,
      platform: "instagram",
      contentType: input.contentType,
      objective: "o",
      targetAudience: "t",
      coreMessage: "c",
      caption: "cap",
      status: input.status as "ready_for_zoho",
    },
  });
  return { initiative, strategy, brief };
}

beforeAll(() => {
  process.env.USE_MOCK_ZOHO = "true";
  process.env.ZOHO_PRODUCT = "mock";
  process.env.ZOHO_SUBMISSION_ENABLED = "true";
  process.env.ZOHO_STATUS_SYNC_ENABLED = "true";
  process.env.REQUIRE_HUMAN_APPROVAL = "true";
  process.env.PUBLISHING_ENABLED = "false";
  process.env.APP_BASE_URL = "https://celebr8-social-media.vercel.app";
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ??
    "postgresql://celebr8:celebr8@localhost:5432/celebr8?schema=public";
});

beforeEach(() => {
  resetMockZohoAdapter();
  delete process.env.ZOHO_CRM_MODULE_API_NAME;
  delete process.env.ZOHO_CRM_FIELD_MAP;
  delete process.env.ZOHO_CRM_STATUS_VALUES;
  delete process.env.ZOHO_OAUTH_SCOPES;
  process.env.USE_MOCK_ZOHO = "true";
  process.env.ZOHO_PRODUCT = "mock";
  process.env.PUBLISHING_ENABLED = "false";
});

describe("Zoho portable config", () => {
  it("uses different module API names from env", () => {
    process.env.ZOHO_PRODUCT = "crm";
    process.env.USE_MOCK_ZOHO = "false";
    process.env.ZOHO_CRM_MODULE_API_NAME = "Celebr8_Reviews";
    expect(getZohoCrmModuleApiName()).toBe("Celebr8_Reviews");
    process.env.ZOHO_CRM_MODULE_API_NAME = "Social_Media_Reviews";
    expect(getZohoCrmModuleApiName()).toBe("Social_Media_Reviews");
  });

  it("maps field API names from env without hardcoding org fields", () => {
    process.env.ZOHO_CRM_FIELD_MAP = JSON.stringify({
      postId: "Content_External_Id",
      reviewStatus: "Approval_State",
    });
    const map = getZohoCrmFieldMap();
    expect(map.postId).toBe("Content_External_Id");
    expect(map.reviewStatus).toBe("Approval_State");
    expect(map.caption).toBe("Caption");
  });

  it("maps status vocabulary both directions", () => {
    expect(mapLogicalStatusToZoho("pending")).toBe("Pending Review");
    expect(mapZohoStatusToLogical("Approved")).toBe("approved");
    expect(mapZohoStatusToLogical("Rejected")).toBe("rejected");
    process.env.ZOHO_CRM_STATUS_VALUES = JSON.stringify({
      pending: "Waiting",
      approved: "OK",
      rejected: "No",
    });
    expect(mapLogicalStatusToZoho("approved")).toBe("OK");
    expect(mapZohoStatusToLogical("Waiting")).toBe("pending");
  });

  it("defaults CRM OAuth scopes when product is crm", () => {
    process.env.ZOHO_PRODUCT = "crm";
    process.env.USE_MOCK_ZOHO = "false";
    delete process.env.ZOHO_OAUTH_SCOPES;
    expect(getZohoOAuthScopes()).toBe("ZohoCRM.modules.ALL");
    expect(getZohoProduct()).toBe("crm");
  });

  it("strips invalid offline_access from ZOHO_OAUTH_SCOPES env", () => {
    process.env.ZOHO_PRODUCT = "crm";
    process.env.USE_MOCK_ZOHO = "false";
    process.env.ZOHO_OAUTH_SCOPES = "ZohoCRM.modules.ALL,offline_access";
    expect(getZohoOAuthScopes()).toBe("ZohoCRM.modules.ALL");
    expect(getZohoOAuthScopes()).not.toContain("offline_access");
  });
});

describe("Token encryption", () => {
  it("round-trips secrets without logging them", () => {
    const enc = encryptSecret("refresh-token-value");
    expect(enc).not.toContain("refresh-token-value");
    expect(decryptSecret(enc)).toBe("refresh-token-value");
  });
});

describe("OAuth state validation", () => {
  it("rejects invalid OAuth state", async () => {
    await expect(
      handleZohoOAuthCallback({ code: "x", state: "not-a-real-state" }),
    ).rejects.toThrow(/Invalid or expired Zoho OAuth state/);
  });

  it("creates CRM auth URL with valid scope and access_type=offline", async () => {
    process.env.USE_MOCK_ZOHO = "false";
    process.env.ZOHO_PRODUCT = "crm";
    process.env.ZOHO_CLIENT_ID = "test-client";
    process.env.ZOHO_REDIRECT_URI =
      "https://celebr8-social-media.vercel.app/api/zoho/callback";
    delete process.env.ZOHO_OAUTH_SCOPES;

    const url = await createZohoAuthUrl("user-1");
    const parsed = new URL(url);
    expect(parsed.pathname).toContain("/oauth/v2/auth");
    expect(parsed.searchParams.get("scope")).toBe("ZohoCRM.modules.ALL");
    expect(parsed.searchParams.get("access_type")).toBe("offline");
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("redirect_uri")).toBe(
      "https://celebr8-social-media.vercel.app/api/zoho/callback",
    );
    expect(parsed.searchParams.get("client_id")).toBe("test-client");
    expect(url).not.toContain("offline_access");
    expect(url).not.toContain("ZOHO_CLIENT_SECRET");
  });

  it("creates auth URL with state CSRF token", async () => {
    process.env.ZOHO_CLIENT_ID = "test-client";
    process.env.ZOHO_REDIRECT_URI =
      "https://celebr8-social-media.vercel.app/api/zoho/callback";
    const url = await createZohoAuthUrl("user-1");
    expect(url).toContain("/oauth/v2/auth");
    expect(url).toContain("state=");
    expect(url).toContain("access_type=offline");
    expect(url).not.toContain("ZOHO_CLIENT_SECRET");
  });
});

describe("Mock adapter review records", () => {
  it("creates pending review and maps post id to external record", async () => {
    const adapter = createZohoReviewAdapter(async () => "tok");
    const created = await adapter.createReviewRecord({
      initiativeId: "init-1",
      initiativeName: "Mother's Day",
      contentBriefId: "post-1",
      contentVersionId: "ver-1",
      platform: "instagram",
      caption: "Celebrate moms",
      mediaType: "still_image",
      mediaUrls: ["https://example.com/a.png"],
    });
    expect(created.status).toBe("pending");
    expect(created.externalRecordId).toContain("ver-1");
    const status = await adapter.getReviewStatus(created.externalRecordId);
    expect(status?.status).toBe("pending");
  });

  it("syncs approved and rejected decisions", async () => {
    const mock = getMockZohoAdapter();
    const created = await mock.createReviewRecord({
      initiativeId: "i",
      initiativeName: "n",
      contentBriefId: "p",
      contentVersionId: "v-approve",
      platform: "instagram",
      caption: "c",
      mediaType: "carousel",
      mediaUrls: [
        "https://example.com/1.png",
        "https://example.com/2.png",
      ],
    });
    mock.setStatus(created.externalRecordId, "approved", "looks good");
    const approved = await mock.getReviewStatus(created.externalRecordId);
    expect(approved?.status).toBe("approved");
    expect(approved?.reviewerNotes).toBe("looks good");

    const rejected = await mock.createReviewRecord({
      initiativeId: "i",
      initiativeName: "n",
      contentBriefId: "p2",
      contentVersionId: "v-reject",
      platform: "instagram",
      caption: "c",
      mediaType: "slideshow_video",
      mediaUrls: ["https://example.com/final.mp4"],
    });
    mock.setStatus(rejected.externalRecordId, "rejected");
    expect((await mock.getReviewStatus(rejected.externalRecordId))?.status).toBe(
      "rejected",
    );
  });
});

describe("Media URL packaging for Zoho", () => {
  it("requires final MP4 for slideshow_video", async () => {
    await expect(
      resolveReviewMediaUrls({
        contentBriefId: "x",
        contentVersionId: "y",
        renderedAssetId: null,
        thumbnailAssetId: null,
        platformMetadataJson: JSON.stringify({
          requiredMedium: "slideshow_video",
        }),
      }),
    ).rejects.toThrow(/final MP4/);
  });

  it("keeps carousel order from metadata", async () => {
    const { initiative, brief } = await seedBrief({
      name: "Zoho media test",
      contentType: "carousel",
      status: "ready_for_zoho",
    });
    const a1 = await prisma.mediaAsset.create({
      data: {
        initiativeId: initiative.id,
        contentBriefId: brief.id,
        type: "composed_slide",
        storageKey: "t/a1.png",
        publicUrl: "https://cdn.example/a1.png",
        mimeType: "image/png",
        status: "ready",
      },
    });
    const a2 = await prisma.mediaAsset.create({
      data: {
        initiativeId: initiative.id,
        contentBriefId: brief.id,
        type: "composed_slide",
        storageKey: "t/a2.png",
        publicUrl: "https://cdn.example/a2.png",
        mimeType: "image/png",
        status: "ready",
      },
    });
    const resolved = await resolveReviewMediaUrls({
      contentBriefId: brief.id,
      contentVersionId: "v",
      renderedAssetId: a2.id,
      thumbnailAssetId: null,
      platformMetadataJson: JSON.stringify({
        requiredMedium: "carousel",
        carouselAssetIds: [a1.id, a2.id],
      }),
    });
    expect(resolved.mediaUrls).toEqual([
      "https://cdn.example/a1.png",
      "https://cdn.example/a2.png",
    ]);
    await prisma.initiative.delete({ where: { id: initiative.id } });
  });

  it("uses video URL as primary for slideshow_video", async () => {
    const { initiative, brief } = await seedBrief({
      name: "Zoho video test",
      contentType: "slideshow_video",
      status: "ready_for_zoho",
    });
    const mp4 = await prisma.mediaAsset.create({
      data: {
        initiativeId: initiative.id,
        contentBriefId: brief.id,
        type: "slideshow_video",
        storageKey: "t/final.mp4",
        publicUrl: "https://cdn.example/final.mp4",
        mimeType: "video/mp4",
        status: "ready",
      },
    });
    const resolved = await resolveReviewMediaUrls({
      contentBriefId: brief.id,
      contentVersionId: "v",
      renderedAssetId: mp4.id,
      thumbnailAssetId: null,
      platformMetadataJson: JSON.stringify({
        requiredMedium: "slideshow_video",
        primaryMediaAssetId: mp4.id,
      }),
    });
    expect(resolved.mediaUrls[0]).toBe("https://cdn.example/final.mp4");
    await prisma.initiative.delete({ where: { id: initiative.id } });
  });
});

describe("Publishing gates with Zoho decisions", () => {
  it("never publishes pending, rejected, or approved when PUBLISHING_ENABLED=false", async () => {
    const { initiative, brief } = await seedBrief({
      name: "Gate test",
      contentType: "single_image",
      status: "awaiting_review",
      initiativeStatus: "content_review",
    });
    const version = await prisma.contentVersion.create({
      data: {
        contentBriefId: brief.id,
        versionNumber: 1,
        caption: "cap",
        hashtagsJson: "[]",
        platformMetadataJson: JSON.stringify({
          requiredMedium: "still_image",
        }),
      },
    });
    await prisma.contentBrief.update({
      where: { id: brief.id },
      data: { currentVersionId: version.id },
    });

    await expect(
      assertContentVersionPublishable({
        contentBriefId: brief.id,
        contentVersionId: version.id,
        platform: "instagram",
      }),
    ).rejects.toThrow(/No valid human approval/);

    const pkg = await prisma.zohoReviewPackage.create({
      data: {
        initiativeId: initiative.id,
        contentBriefId: brief.id,
        contentVersionId: version.id,
        platform: "instagram",
        title: "Post",
        objective: "o",
        caption: "cap",
        reviewMode: "zoho_draft_with_internal_approval",
        status: "awaiting_review",
        zohoDraftId: "mock-crm-gate",
        externalRequestId: `gate:${brief.id}`,
      },
    });

    await recordZohoDecision({
      reviewPackageId: pkg.id,
      decision: "rejected",
      source: "zoho",
    });
    await expect(
      assertContentVersionPublishable({
        contentBriefId: brief.id,
        contentVersionId: version.id,
        platform: "instagram",
      }),
    ).rejects.toThrow(/No valid human approval/);

    // Separate post for approve path
    const { initiative: init2, brief: brief2 } = await seedBrief({
      name: "Gate approve",
      contentType: "single_image",
      status: "awaiting_review",
      initiativeStatus: "content_review",
    });
    const version2 = await prisma.contentVersion.create({
      data: {
        contentBriefId: brief2.id,
        versionNumber: 1,
        caption: "cap",
        hashtagsJson: "[]",
        platformMetadataJson: JSON.stringify({
          requiredMedium: "still_image",
        }),
      },
    });
    await prisma.contentBrief.update({
      where: { id: brief2.id },
      data: { currentVersionId: version2.id },
    });
    const pkg2 = await prisma.zohoReviewPackage.create({
      data: {
        initiativeId: init2.id,
        contentBriefId: brief2.id,
        contentVersionId: version2.id,
        platform: "instagram",
        title: "Post",
        objective: "o",
        caption: "cap",
        reviewMode: "zoho_draft_with_internal_approval",
        status: "awaiting_review",
        zohoDraftId: "mock-crm-gate-2",
        externalRequestId: `gate2:${brief2.id}`,
      },
    });
    await recordZohoDecision({
      reviewPackageId: pkg2.id,
      decision: "approved",
      source: "zoho",
    });

    process.env.PUBLISHING_ENABLED = "false";
    await expect(
      scheduleApprovedContent({
        contentBriefId: brief2.id,
        contentVersionId: version2.id,
      }),
    ).rejects.toThrow(/PUBLISHING_ENABLED is false/);

    await prisma.initiative.delete({ where: { id: initiative.id } });
    await prisma.initiative.delete({ where: { id: init2.id } });
  });
});

describe("Submit + sync idempotency (mock)", () => {
  it("creates pending package after media ready and applies CRM decision on sync", async () => {
    const { initiative, brief } = await seedBrief({
      name: "Submit sync",
      contentType: "single_image",
      status: "ready_for_zoho",
      initiativeStatus: "generating_content",
    });
    const asset = await prisma.mediaAsset.create({
      data: {
        initiativeId: initiative.id,
        contentBriefId: brief.id,
        type: "composed_slide",
        storageKey: "s/still.png",
        publicUrl: "https://cdn.example/still.png",
        mimeType: "image/png",
        status: "ready",
      },
    });
    const version = await prisma.contentVersion.create({
      data: {
        contentBriefId: brief.id,
        versionNumber: 1,
        caption: "hello",
        hashtagsJson: "[]",
        renderedAssetId: asset.id,
        platformMetadataJson: JSON.stringify({
          requiredMedium: "still_image",
        }),
      },
    });
    await prisma.contentBrief.update({
      where: { id: brief.id },
      data: { currentVersionId: version.id },
    });

    await submitContentToZoho(brief.id);
    const pkg = await prisma.zohoReviewPackage.findFirst({
      where: { contentBriefId: brief.id },
    });
    expect(pkg?.status).toBe("awaiting_review");
    expect(pkg?.zohoDraftId).toBeTruthy();
    expect(pkg?.contentBriefId).toBe(brief.id);

    await submitContentToZoho(brief.id);
    const count = await prisma.zohoReviewPackage.count({
      where: { contentBriefId: brief.id, status: { not: "failed" } },
    });
    expect(count).toBe(1);

    getMockZohoAdapter().setStatus(pkg!.zohoDraftId!, "approved");
    const sync = await syncZohoReviewDecisions();
    expect(sync.applied).toBeGreaterThanOrEqual(1);

    const updated = await prisma.zohoReviewPackage.findUnique({
      where: { id: pkg!.id },
    });
    expect(updated?.status).toBe("approved");

    await prisma.initiative.delete({ where: { id: initiative.id } });
  });

  it("surfaces Zoho API failures without inventing approval", async () => {
    process.env.USE_MOCK_ZOHO = "false";
    process.env.ZOHO_PRODUCT = "crm";
    process.env.ZOHO_CLIENT_ID = "x";
    process.env.ZOHO_CLIENT_SECRET = "y";

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "boom" }), { status: 500 }),
    );

    const { CrmZohoReviewAdapter } = await import("@/lib/zoho/crmAdapter");
    const adapter = new CrmZohoReviewAdapter(async () => "bad-token");
    await expect(
      adapter.createReviewRecord({
        initiativeId: "i",
        initiativeName: "n",
        contentBriefId: "p",
        contentVersionId: "v",
        platform: "instagram",
        caption: "c",
        mediaType: "still_image",
        mediaUrls: ["https://example.com/a.png"],
      }),
    ).rejects.toThrow(/Zoho CRM create failed/);

    fetchMock.mockRestore();
    process.env.USE_MOCK_ZOHO = "true";
    process.env.ZOHO_PRODUCT = "mock";
  });
});
