import { prisma } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/zoho/config";
import { buildLocalMediaUrl } from "@/lib/media/storage";

function absolutizeMediaUrl(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath) return null;
  if (/^https?:\/\//i.test(urlOrPath)) return urlOrPath;
  const base = getAppBaseUrl().replace(/\/$/, "");
  const path = urlOrPath.startsWith("/") ? urlOrPath : `/${urlOrPath}`;
  return `${base}${path}`;
}

/**
 * Resolve ordered, absolute media URLs for Zoho review.
 * slideshow_video → final MP4 first; carousel keeps order; still → final image.
 */
export async function resolveReviewMediaUrls(input: {
  contentBriefId: string;
  contentVersionId: string;
  renderedAssetId: string | null;
  thumbnailAssetId: string | null;
  platformMetadataJson: string;
  contentType?: string | null;
}): Promise<{
  mediaType: string;
  mediaUrls: string[];
  mediaAssetIds: string[];
}> {
  let requiredMedium =
    input.contentType === "text_post" || input.contentType === "text_only"
      ? "text_only"
      : "still_image";
  let carouselAssetIds: string[] = [];
  let primaryMediaAssetId: string | undefined;
  let mediaKind: string | undefined;

  try {
    const meta = JSON.parse(input.platformMetadataJson) as {
      requiredMedium?: string;
      carouselAssetIds?: string[];
      mediaKind?: string;
      primaryMediaAssetId?: string;
    };
    requiredMedium =
      meta.requiredMedium ?? meta.mediaKind ?? requiredMedium;
    carouselAssetIds = meta.carouselAssetIds ?? [];
    primaryMediaAssetId = meta.primaryMediaAssetId;
    mediaKind = meta.mediaKind;
  } catch {
    // ignore
  }

  const mediaType = requiredMedium || mediaKind || "still_image";

  const ids: string[] = [];
  if (mediaType === "slideshow_video") {
    const primary =
      primaryMediaAssetId ?? input.renderedAssetId ?? undefined;
    if (!primary) {
      throw new Error(
        "slideshow_video requires a final MP4 before Zoho submission",
      );
    }
    ids.push(primary);
  } else if (mediaType === "carousel" && carouselAssetIds.length) {
    ids.push(...carouselAssetIds);
  } else if (mediaType !== "text_only") {
    if (input.renderedAssetId) ids.push(input.renderedAssetId);
    else if (input.thumbnailAssetId) ids.push(input.thumbnailAssetId);
  }

  if (!ids.length && mediaType !== "text_only") {
    throw new Error("Final media is not ready for Zoho review");
  }

  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: ids } },
  });
  const byId = new Map(assets.map((a) => [a.id, a]));

  const mediaUrls: string[] = [];
  for (const id of ids) {
    const asset = byId.get(id);
    if (!asset) {
      throw new Error(`Media asset missing for Zoho review: ${id}`);
    }
    if (asset.status !== "ready") {
      throw new Error(`Media asset not ready for Zoho review: ${id}`);
    }
    if (mediaType === "slideshow_video" && !asset.mimeType.startsWith("video/")) {
      throw new Error(
        `slideshow_video primary asset must be video/*, got ${asset.mimeType}`,
      );
    }
    const url =
      absolutizeMediaUrl(asset.publicUrl) ??
      absolutizeMediaUrl(buildLocalMediaUrl(asset.storageKey));
    if (!url) throw new Error(`No public URL for media asset ${id}`);
    mediaUrls.push(url);
  }

  return { mediaType, mediaUrls, mediaAssetIds: ids };
}
