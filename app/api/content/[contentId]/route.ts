import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs/queue";
import { requestRevision } from "@/lib/workflow/revisionService";
import { recordZohoDecision } from "@/lib/zoho/client";
import { scheduleApprovedContent } from "@/lib/workflow/publishing";
import { ApprovalGuardError } from "@/lib/workflow/approvalGuard";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  const { contentId } = await ctx.params;
  const content = await prisma.contentBrief.findUnique({
    where: { id: contentId },
    include: {
      slideshow: { include: { slides: { orderBy: { slideNumber: "asc" } } } },
      versions: { orderBy: { versionNumber: "desc" } },
      mediaAssets: { orderBy: { createdAt: "desc" } },
      reviewPackages: { orderBy: { createdAt: "desc" } },
      approvalEvents: { orderBy: { createdAt: "desc" } },
      revisionRequests: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!content) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ content });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  const { contentId } = await ctx.params;
  const body = await req.json();
  const content = await prisma.contentBrief.update({
    where: { id: contentId },
    data: {
      caption: body.caption,
      callToAction: body.callToAction,
      hashtagsJson: body.hashtags
        ? JSON.stringify(body.hashtags)
        : undefined,
      proposedPublishAt: body.proposedPublishAt
        ? new Date(body.proposedPublishAt)
        : undefined,
    },
  });
  return NextResponse.json({ content });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  const { contentId } = await ctx.params;
  const body = await req.json();
  const action = body.action as string;

  try {
    if (action === "generate") {
      const job = await enqueueJob({
        type: "GENERATE_CONTENT_PIPELINE",
        payload: { contentBriefId: contentId },
        idempotencyKey: `pipeline:${contentId}:${Date.now()}`,
      });
      return NextResponse.json({ job });
    }
    if (action === "submit-to-zoho") {
      const job = await enqueueJob({
        type: "SUBMIT_TO_ZOHO",
        payload: { contentBriefId: contentId },
        idempotencyKey: `zoho:${contentId}:${Date.now()}`,
      });
      return NextResponse.json({ job });
    }
    if (action === "request-revision") {
      const revision = await requestRevision({
        contentBriefId: contentId,
        type: body.type ?? "general_revision",
        instruction: body.instruction,
        targetSlideId: body.targetSlideId,
        source: body.source ?? "web",
        requestedByUserId: body.actorUserId,
        requestedByExternalIdentity: body.actorExternalId,
      });
      return NextResponse.json({ revision });
    }
    if (action === "approve" || action === "reject") {
      const content = await prisma.contentBrief.findUniqueOrThrow({
        where: { id: contentId },
        include: { reviewPackages: { orderBy: { createdAt: "desc" }, take: 1 } },
      });
      const pkg = content.reviewPackages[0];
      if (!pkg) {
        return NextResponse.json(
          { error: "No review package to decide on" },
          { status: 400 },
        );
      }
      await recordZohoDecision({
        reviewPackageId: pkg.id,
        decision:
          action === "approve"
            ? body.withEdits
              ? "approved_with_edits"
              : "approved"
            : "rejected",
        actorUserId: body.actorUserId,
        actorExternalId: body.actorExternalId,
        actorDisplayName: body.actorDisplayName,
        comments: body.comments,
        source: "web",
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "schedule") {
      const record = await scheduleApprovedContent({
        contentBriefId: contentId,
        contentVersionId: body.contentVersionId,
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : undefined,
        actorUserId: body.actorUserId,
      });
      return NextResponse.json({ record });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    const status = error instanceof ApprovalGuardError ? 403 : 400;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status },
    );
  }
}
