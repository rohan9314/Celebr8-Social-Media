import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs/queue";
import {
  parseRequiredMedium,
  shouldRenderSlideshow,
} from "@/lib/media/requiredMedium";
import { featureFlags } from "@/lib/config/featureFlags";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }
  const { contentId } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as {
    convertCarouselToVideo?: boolean;
    requiredMedium?: string;
  };
  const brief = await prisma.contentBrief.findUnique({ where: { id: contentId } });
  if (!brief) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const medium = parseRequiredMedium(
    body.requiredMedium ?? brief.requiredMedium,
    brief.contentType,
  );
  const convert = body.convertCarouselToVideo ?? brief.convertCarouselToVideo;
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
