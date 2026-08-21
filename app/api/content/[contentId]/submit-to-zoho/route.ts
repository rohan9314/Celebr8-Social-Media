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
    type: "SUBMIT_TO_ZOHO",
    initiativeId: brief.initiativeId,
    payload: { contentBriefId: contentId },
    idempotencyKey: `zoho:${contentId}:manual:${Date.now()}`,
  });
  return NextResponse.json({ queued: true });
}
