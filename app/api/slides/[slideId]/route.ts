import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requestRevision } from "@/lib/workflow/revisionService";
import { saveMediaBuffer, buildLocalMediaUrl } from "@/lib/media/storage";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ slideId: string }> },
) {
  const { slideId } = await ctx.params;
  const body = await req.json();
  const slide = await prisma.slide.update({
    where: { id: slideId },
    data: {
      overlayText: body.overlayText,
      imagePrompt: body.imagePrompt,
      durationSeconds: body.durationSeconds,
      motionEffect: body.motionEffect,
      transitionEffect: body.transitionEffect,
      slideNumber: body.slideNumber,
    },
  });
  return NextResponse.json({ slide });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slideId: string }> },
) {
  const { slideId } = await ctx.params;
  const body = await req.json();
  const slide = await prisma.slide.findUniqueOrThrow({
    where: { id: slideId },
    include: { slideshow: true },
  });

  if (body.action === "regenerate") {
    const revision = await requestRevision({
      contentBriefId: slide.slideshow.contentBriefId,
      type: "regenerate_slide",
      instruction: body.instruction ?? "Regenerate this slide",
      targetSlideId: slideId,
      source: "web",
      requestedByUserId: body.actorUserId,
    });
    return NextResponse.json({ revision });
  }

  if (body.action === "replace" && body.imageBase64) {
    const buffer = Buffer.from(body.imageBase64, "base64");
    const brief = await prisma.contentBrief.findUniqueOrThrow({
      where: { id: slide.slideshow.contentBriefId },
    });
    const saved = await saveMediaBuffer({
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      filename: `slide-${slide.slideNumber}-replaced.png`,
      buffer,
      mimeType: body.mimeType ?? "image/png",
    });
    const asset = await prisma.mediaAsset.create({
      data: {
        initiativeId: brief.initiativeId,
        contentBriefId: brief.id,
        slideId,
        type: "composed_slide",
        storageKey: saved.storageKey,
        publicUrl: buildLocalMediaUrl(saved.storageKey),
        mimeType: body.mimeType ?? "image/png",
        fileSizeBytes: saved.fileSizeBytes,
        checksum: saved.checksum,
        status: "ready",
      },
    });
    await prisma.slide.update({
      where: { id: slideId },
      data: { currentMediaAssetId: asset.id, generationStatus: "ready" },
    });
    return NextResponse.json({ asset });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
