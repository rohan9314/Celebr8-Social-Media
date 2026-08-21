import { prisma } from "@/lib/db";
import { featureFlags } from "@/lib/config/featureFlags";
import { parseRoles } from "@/lib/auth/roles";
import { getZohoConnectionKey } from "@/lib/zoho/config";

export class ApprovalGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApprovalGuardError";
  }
}

/**
 * Mandatory gate: no scheduling/publishing without a valid recorded approval
 * for the exact content version.
 */
export async function assertContentVersionPublishable(input: {
  contentBriefId: string;
  contentVersionId: string;
  platform: string;
}): Promise<void> {
  if (featureFlags.requireHumanApproval() === false) {
    // Still require explicit env opt-out; never silently skip in production-like setups.
    if (process.env.NODE_ENV === "production") {
      throw new ApprovalGuardError(
        "REQUIRE_HUMAN_APPROVAL cannot be disabled in production",
      );
    }
  } else {
    // default path — require approval
  }

  const brief = await prisma.contentBrief.findUnique({
    where: { id: input.contentBriefId },
    include: { initiative: true },
  });
  if (!brief) throw new ApprovalGuardError("Content brief not found");
  if (brief.platform !== input.platform) {
    throw new ApprovalGuardError("Platform mismatch for content brief");
  }
  if (brief.currentVersionId !== input.contentVersionId) {
    throw new ApprovalGuardError(
      "Only the active content version can be scheduled/published",
    );
  }
  if (
    brief.initiative.status === "paused" ||
    brief.initiative.status === "cancelled"
  ) {
    throw new ApprovalGuardError(
      `Initiative is ${brief.initiative.status} and cannot publish`,
    );
  }

  const version = await prisma.contentVersion.findUnique({
    where: { id: input.contentVersionId },
  });
  if (!version || version.contentBriefId !== input.contentBriefId) {
    throw new ApprovalGuardError("Content version not found for brief");
  }

  const approval = await prisma.approvalEvent.findFirst({
    where: {
      contentBriefId: input.contentBriefId,
      contentVersionId: input.contentVersionId,
      decision: { in: ["approved", "approved_with_edits"] },
      isStale: false,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!approval) {
    throw new ApprovalGuardError(
      "No valid human approval exists for this content version",
    );
  }

  if (approval.actorUserId) {
    const user = await prisma.user.findUnique({
      where: { id: approval.actorUserId },
    });
    if (user) {
      const roles = parseRoles(user.roles);
      if (
        !roles.includes("approver") &&
        !roles.includes("administrator") &&
        !roles.includes("campaign_manager")
      ) {
        // Env-configured Slack approvers may not have DB roles yet — allow if external ID on allowlist was used at approval time.
        if (!approval.actorExternalId) {
          throw new ApprovalGuardError("Approver lacked required role");
        }
      }
    }
  }

  if (brief.contentType === "slideshow_video" && !version.renderedAssetId) {
    throw new ApprovalGuardError("Rendered media is missing");
  }

  if (featureFlags.zohoSubmissionEnabled()) {
    const connection = await prisma.zohoConnection.findFirst({
      where: { organizationId: getZohoConnectionKey() },
      orderBy: { updatedAt: "desc" },
    });
    if (
      connection &&
      connection.status !== "connected" &&
      process.env.USE_MOCK_ZOHO !== "true"
    ) {
      throw new ApprovalGuardError("Zoho connection is not healthy");
    }
  }
}
