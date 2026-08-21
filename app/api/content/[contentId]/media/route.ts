import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs/queue";
import { prepareContentMedia } from "@/lib/media/prepareContentMedia";
import {
  parseRequiredMedium,
  shouldRenderSlideshow,
} from "@/lib/media/requiredMedium";
import { featureFlags } from "@/lib/config/featureFlags";
import { transitionContent } from "@/lib/workflow/contentPipeline";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  const { contentId } = await ctx.params;
  const brief = await prisma.contentBrief.findUnique({
    where: { id: contentId },
    include: {
      mediaAssets: { where: { status: "ready" }, orderBy: { createdAt: "desc" } },
      versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      mediaRenders: { orderBy: { createdAt: "desc" }, take: 5 },
      renderPlans: { orderBy: { createdAt: "desc" }, take: 3 },
    },
  });
  if (!brief) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({
    contentId,
    requiredMedium: brief.requiredMedium,
    convertCarouselToVideo: brief.convertCarouselToVideo,
    status: brief.status,
    currentVersionId: brief.currentVersionId,
    mediaAssets: brief.mediaAssets,
    latestVersion: brief.versions[0] ?? null,
    mediaRenders: brief.mediaRenders,
    renderPlans: brief.renderPlans,
  });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }

  const { contentId } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    convertCarouselToVideo?: boolean;
    requiredMedium?: string;
  };

  const brief = await prisma.contentBrief.findUnique({ where: { id: contentId } });
  if (!brief) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (body.action === "prepare-media" || !body.action) {
    try {
      const prepared = await prepareContentMedia(contentId);
      if (brief.status === "composing_slides" || brief.status === "rendering") {
        await transitionContent(contentId, "ready_for_zoho").catch(() => undefined);
      }
      return NextResponse.json({ prepared });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Prepare failed" },
        { status: 400 },
      );
    }
  }

  if (body.action === "render-slideshow") {
    const medium = parseRequiredMedium(
      body.requiredMedium ?? brief.requiredMedium,
      brief.contentType,
    );
    const convert =
      body.convertCarouselToVideo ?? brief.convertCarouselToVideo;
    if (!shouldRenderSlideshow({ requiredMedium: medium, convertCarouselToVideo: convert })) {
      return NextResponse.json(
        {
          code: "CONTENT_MEDIUM_NOT_VIDEO",
          message:
            "This content item is configured as a still image or carousel and must not be rendered as a slideshow.",
        },
        { status: 400 },
      );
    }
    await prisma.contentBrief.update({
      where: { id: contentId },
      data: {
        requiredMedium: "slideshow_video",
        convertCarouselToVideo: convert,
      },
    });
    await enqueueJob({
      type: "GENERATE_CONTENT_PIPELINE",
      initiativeId: brief.initiativeId,
      payload: { contentBriefId: contentId },
      idempotencyKey: `pipeline-rerender:${contentId}:${Date.now()}`,
    });
    return NextResponse.json({ queued: true });
  }

  if (body.action === "retry-render") {
    await enqueueJob({
      type: "GENERATE_CONTENT_PIPELINE",
      initiativeId: brief.initiativeId,
      payload: { contentBriefId: contentId },
      idempotencyKey: `pipeline-retry:${contentId}:${Date.now()}`,
    });
    return NextResponse.json({ queued: true });
  }

  if (body.action === "submit-to-zoho") {
    await enqueueJob({
      type: "SUBMIT_TO_ZOHO",
      initiativeId: brief.initiativeId,
      payload: { contentBriefId: contentId },
      idempotencyKey: `zoho:${contentId}:manual:${Date.now()}`,
    });
    return NextResponse.json({ queued: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
