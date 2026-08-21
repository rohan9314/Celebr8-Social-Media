import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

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
