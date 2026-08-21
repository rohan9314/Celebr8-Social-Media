import type { ContentType, RequiredMedium } from "@/lib/generated/prisma";

export type RequiredMediumValue =
  | "still_image"
  | "carousel"
  | "slideshow_video"
  | "text_only";

/** Map legacy ContentType → RequiredMedium. Never infer from image count. */
export function requiredMediumFromContentType(
  contentType: ContentType | string,
): RequiredMedium {
  switch (contentType) {
    case "single_image":
      return "still_image";
    case "carousel":
      return "carousel";
    case "text_post":
      return "text_only";
    case "slideshow_video":
    default:
      return "slideshow_video";
  }
}

export function contentTypeFromRequiredMedium(
  medium: RequiredMediumValue | RequiredMedium,
): ContentType {
  switch (medium) {
    case "still_image":
      return "single_image";
    case "carousel":
      return "carousel";
    case "text_only":
      return "text_post";
    case "slideshow_video":
    default:
      return "slideshow_video";
  }
}

export function parseRequiredMedium(
  value: unknown,
  fallbackContentType?: ContentType | string,
): RequiredMedium {
  if (
    value === "still_image" ||
    value === "carousel" ||
    value === "slideshow_video" ||
    value === "text_only"
  ) {
    return value;
  }
  if (fallbackContentType) {
    return requiredMediumFromContentType(fallbackContentType);
  }
  return "slideshow_video";
}

export function assertMediumImageCounts(input: {
  requiredMedium: RequiredMedium;
  imageCount: number;
  convertCarouselToVideo?: boolean;
}): void {
  const { requiredMedium, imageCount, convertCarouselToVideo } = input;
  if (requiredMedium === "text_only") {
    return;
  }
  if (requiredMedium === "still_image" && imageCount !== 1) {
    throw new Error(
      `still_image requires exactly one image (got ${imageCount})`,
    );
  }
  if (requiredMedium === "carousel" && !convertCarouselToVideo && imageCount < 2) {
    throw new Error(`carousel requires at least two images (got ${imageCount})`);
  }
  if (
    (requiredMedium === "slideshow_video" ||
      (requiredMedium === "carousel" && convertCarouselToVideo)) &&
    imageCount < 2
  ) {
    throw new Error(
      `slideshow_video requires at least two ordered images (got ${imageCount})`,
    );
  }
}

export function shouldRenderSlideshow(input: {
  requiredMedium: RequiredMedium;
  convertCarouselToVideo?: boolean;
}): boolean {
  if (input.requiredMedium === "slideshow_video") return true;
  if (input.requiredMedium === "carousel" && input.convertCarouselToVideo) {
    return true;
  }
  return false;
}
