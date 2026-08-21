import { NextRequest, NextResponse } from "next/server";
import { prepareContentMedia } from "@/lib/media/prepareContentMedia";
import { transitionContent } from "@/lib/workflow/contentPipeline";
import { prisma } from "@/lib/db";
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
