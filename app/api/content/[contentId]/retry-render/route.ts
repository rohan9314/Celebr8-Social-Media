import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs/queue";
import { featureFlags } from "@/lib/config/featureFlags";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }
  const { contentId } = await ctx.params;
  const brief = await prisma.contentBrief.findUnique({ where: { id: contentId } });
  if (!brief) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await enqueueJob({
    type: "GENERATE_CONTENT_PIPELINE",
    initiativeId: brief.initiativeId,
    payload: { contentBriefId: contentId },
    idempotencyKey: `pipeline-retry:${contentId}:${Date.now()}`,
  });
  return NextResponse.json({ queued: true });
}
