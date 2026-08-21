"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { asText, parseJsonField } from "@/lib/workflow/uiHelpers";

type SlideRow = {
  id: string;
  slideNumber: number;
  purpose: string;
  overlayText?: string | null;
  imagePrompt: string;
  negativePrompt?: string | null;
  generationStatus: string;
};

type MediaRow = {
  id: string;
  type: string;
  publicUrl?: string | null;
  prompt?: string | null;
  slideId?: string | null;
  mimeType?: string;
};

type VersionRow = {
  id: string;
  versionNumber: number;
  caption: string;
  hashtagsJson?: string;
  source: string;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-celebr8-muted">
        {label}
      </p>
      <div className="whitespace-pre-wrap text-sm text-celebr8-text">{children}</div>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block rounded bg-celebr8-primary/10 px-2 py-0.5 text-xs text-celebr8-dark">
      {children}
    </span>
  );
}

export default function ContentDetailPage() {
  const params = useParams<{ id: string; contentId: string }>();
  const [content, setContent] = useState<Record<string, unknown> | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/content/${params.contentId}`);
    const json = await res.json();
    if (res.ok) setContent(json.content);
  }, [params.contentId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!content) return;
    const status = String(content.status ?? "");
    const inProgress = [
      "queued",
      "brief_created",
      "generating_images",
      "composing_slides",
      "rendering",
    ].includes(status);
    if (!inProgress) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [content, load]);

  async function action(body: Record<string, unknown>) {
    setMessage(null);
    const res = await fetch(`/api/content/${params.contentId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    setMessage(res.ok ? "OK" : json.error ?? "Failed");
    await fetch("/api/workflow/health", { method: "POST" });
    await load();
  }

  if (!content) return <p className="p-8 text-celebr8-muted">Loading…</p>;

  const slideshow = content.slideshow as
    | {
        slides: SlideRow[];
        voiceoverJson?: string;
        musicJson?: string;
        visualStyleJson?: string;
        aspectRatio?: string;
        durationSeconds?: number;
      }
    | null
    | undefined;
  const versions = (content.versions as VersionRow[]) ?? [];
  const reviews = (content.reviewPackages as Array<Record<string, unknown>>) ?? [];
  const media = (content.mediaAssets as MediaRow[]) ?? [];
  const currentVersionId = content.currentVersionId as string | null;
  const hashtags = parseJsonField<string[]>(content.hashtagsJson, []);
  const mentions = parseJsonField<string[]>(content.mentionsJson, []);
  const voiceover = parseJsonField<Record<string, unknown>>(
    slideshow?.voiceoverJson,
    {},
  );
  const music = parseJsonField<Record<string, unknown>>(slideshow?.musicJson, {});
  const visualStyle = parseJsonField<Record<string, unknown>>(
    slideshow?.visualStyleJson,
    {},
  );
  const style = asText(visualStyle.style, "");
  const lighting = asText(visualStyle.lighting, "");
  const colorMood = asText(visualStyle.colorMood, "");
  const consistency = asText(visualStyle.consistencyPrompt, "");
  const musicMood = asText(music.mood, "");
  const musicEnabled = Boolean(music.enabled);
  const slides = slideshow?.slides ?? [];
  const video = media.find(
    (m) =>
      m.type === "slideshow_video" ||
      (m.mimeType?.startsWith("video/") && m.publicUrl),
  );
  const wantsVideo =
    content.requiredMedium === "slideshow_video" ||
    content.contentType === "slideshow_video" ||
    (content.requiredMedium === "carousel" &&
      Boolean(content.convertCarouselToVideo));
  const status = asText(content.status);
  const isFailed = status === "failed";
  const isGenerating = [
    "queued",
    "brief_created",
    "generating_images",
    "composing_slides",
    "rendering",
  ].includes(status);

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <div>
        <Link
          href={`/initiatives/${params.id}#content-${params.contentId}`}
          className="text-sm text-celebr8-primary"
        >
          ← Back to initiative content
        </Link>
        <h1 className="mt-2 text-3xl font-bold text-celebr8-dark">
          {asText(content.title)}
        </h1>
        <p className="mt-1 text-sm uppercase tracking-wide text-celebr8-muted">
          {asText(content.status).replaceAll("_", " ")} ·{" "}
          {asText(content.platform)} ·{" "}
          {asText(content.contentType).replaceAll("_", " ")}
        </p>
        {isFailed && (
          <p className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            Generation failed
            {typeof content.errorMessage === "string" && content.errorMessage
              ? `: ${content.errorMessage}`
              : "."}
          </p>
        )}
        {isGenerating && (
          <p className="mt-3 flex items-center gap-2 text-sm text-celebr8-muted">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-celebr8-primary border-t-transparent" />
            Media generation in progress…
          </p>
        )}
        <p className="mt-3 rounded border border-celebr8-primary/15 bg-celebr8-surface px-3 py-2 text-sm text-celebr8-dark">
          <span className="font-semibold">Medium:</span>{" "}
          {asText(
            content.requiredMedium,
            asText(content.contentType),
          ).replaceAll("_", " ")}
          {content.requiredMedium === "still_image" ||
          content.contentType === "single_image"
            ? " — still image (no video rendering)"
            : content.requiredMedium === "carousel" ||
                content.contentType === "carousel"
              ? content.convertCarouselToVideo
                ? " — carousel (convert-to-video enabled)"
                : " — carousel (ordered images, no MP4)"
              : content.requiredMedium === "text_only" ||
                  content.contentType === "text_post"
                ? " — text only"
                : " — slideshow video (FFmpeg from existing images)"}
        </p>
      </div>

      <nav className="flex flex-wrap gap-3 border-b border-celebr8-primary/15 pb-3 text-sm">
        <a href="#brief" className="text-celebr8-primary">
          Brief
        </a>
        <a href="#caption" className="text-celebr8-primary">
          Caption
        </a>
        <a href="#slides" className="text-celebr8-primary">
          Slides
        </a>
        <a href="#media" className="text-celebr8-primary">
          Media
        </a>
        <a href="#versions" className="text-celebr8-primary">
          Versions
        </a>
      </nav>

      <section id="brief" className="space-y-4">
        <h2 className="text-xl font-semibold text-celebr8-dark">
          AI brief
        </h2>
        <p className="text-sm text-celebr8-muted">
          Generated description for this content piece (OpenAI / DeepSeek / Hermes).
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Objective">{asText(content.objective)}</Field>
          <Field label="Target audience">{asText(content.targetAudience)}</Field>
          <Field label="Core message">{asText(content.coreMessage)}</Field>
          <Field label="Call to action">{asText(content.callToAction)}</Field>
        </div>
        {style || lighting || colorMood || consistency ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {style ? <Field label="Style">{style}</Field> : null}
            {lighting ? <Field label="Lighting">{lighting}</Field> : null}
            {colorMood ? <Field label="Color mood">{colorMood}</Field> : null}
            {consistency ? (
              <div className="sm:col-span-2">
                <Field label="Consistency guidance">{consistency}</Field>
              </div>
            ) : null}
          </div>
        ) : null}
        {typeof voiceover.script === "string" && voiceover.script && (
          <Field label="Voiceover script">{String(voiceover.script)}</Field>
        )}
        {musicMood || musicEnabled ? (
          <Field label="Music direction">
            {musicMood || (musicEnabled ? "Enabled" : "—")}
          </Field>
        ) : null}
      </section>

      <section id="caption" className="space-y-3 border-t border-celebr8-primary/10 pt-8">
        <h2 className="text-xl font-semibold text-celebr8-dark">Caption</h2>
        <p className="whitespace-pre-wrap rounded border border-celebr8-primary/15 bg-celebr8-surface p-4 text-sm">
          {asText(content.caption, "No caption yet")}
        </p>
        {hashtags.length > 0 && (
          <Field label="Hashtags">
            <div className="flex flex-wrap gap-1">
              {hashtags.map((tag) => (
                <Chip key={tag}>{tag.startsWith("#") ? tag : `#${tag}`}</Chip>
              ))}
            </div>
          </Field>
        )}
        {mentions.length > 0 && (
          <Field label="Mentions">
            <div className="flex flex-wrap gap-1">
              {mentions.map((m) => (
                <Chip key={m}>{m}</Chip>
              ))}
            </div>
          </Field>
        )}
      </section>

      {slides.length > 0 && (
        <section id="slides" className="space-y-4 border-t border-celebr8-primary/10 pt-8">
          <h2 className="text-xl font-semibold text-celebr8-dark">
            Slides & prompts
          </h2>
          <p className="text-sm text-celebr8-muted">
            Purpose, overlay copy, and image prompts used for generation.
            {slideshow?.aspectRatio
              ? ` · ${slideshow.aspectRatio}`
              : ""}
            {slideshow?.durationSeconds
              ? ` · ${slideshow.durationSeconds}s`
              : ""}
          </p>
          <div className="space-y-3">
            {slides.map((slide) => {
              const slideMedia = media.find(
                (m) => m.slideId === slide.id && m.publicUrl,
              );
              return (
                <div
                  key={slide.id}
                  className="grid gap-3 rounded-lg border border-celebr8-primary/15 bg-celebr8-surface p-4 sm:grid-cols-[auto_1fr]"
                >
                  {slideMedia?.publicUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={slideMedia.publicUrl}
                      alt={`Slide ${slide.slideNumber}`}
                      className="h-36 w-36 rounded object-cover"
                    />
                  ) : (
                    <div className="flex h-36 w-36 items-center justify-center rounded bg-celebr8-bg text-xs text-celebr8-muted">
                      Pending image
                    </div>
                  )}
                  <div className="space-y-3">
                    <p className="font-medium text-celebr8-dark">
                      Slide {slide.slideNumber}: {slide.purpose}
                      <span className="ml-2 text-xs uppercase text-celebr8-muted">
                        {slide.generationStatus}
                      </span>
                    </p>
                    {slide.overlayText && (
                      <Field label="Overlay text">{slide.overlayText}</Field>
                    )}
                    <Field label="Image prompt">{slide.imagePrompt}</Field>
                    {slide.negativePrompt && (
                      <Field label="Negative prompt">{slide.negativePrompt}</Field>
                    )}
                    <button
                      type="button"
                      className="text-xs text-celebr8-primary underline"
                      onClick={() =>
                        void action({
                          action: "request-revision",
                          type: "regenerate_slide",
                          targetSlideId: slide.id,
                          instruction: "Make this slide more hopeful and warm",
                        })
                      }
                    >
                      Request hopeful revision
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section id="media" className="space-y-4 border-t border-celebr8-primary/10 pt-8">
        <h2 className="text-xl font-semibold text-celebr8-dark">Generated media</h2>
        {!media.length && (
          <p className="text-sm text-celebr8-muted">No media assets yet.</p>
        )}
        {video?.publicUrl && wantsVideo && (
          <video
            controls
            playsInline
            className="max-h-96 w-full rounded border border-celebr8-primary/15 bg-black"
            src={video.publicUrl}
          />
        )}
        {wantsVideo && !video?.publicUrl && isFailed && (
          <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            Expected an MP4 for this video medium, but none was produced.
          </p>
        )}
        {wantsVideo && !video?.publicUrl && isGenerating && (
          <p className="text-sm text-celebr8-muted">Building slideshow MP4…</p>
        )}
        {(content.requiredMedium === "still_image" ||
          content.contentType === "single_image") &&
          !video?.publicUrl && (
            <p className="text-sm text-celebr8-muted">
              No video rendering required for still-image content.
            </p>
          )}
        {(content.requiredMedium === "carousel" ||
          content.contentType === "carousel") &&
          !content.convertCarouselToVideo && (
            <p className="text-sm text-celebr8-muted">
              Carousel images are kept as an ordered set — not stitched into an
              MP4.
            </p>
          )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {media
            .filter((m) => m.publicUrl && !m.mimeType?.startsWith("video/"))
            .map((m) => (
              <figure
                key={m.id}
                className="overflow-hidden rounded border border-celebr8-primary/15 bg-white"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={m.publicUrl!}
                  alt={m.type}
                  className="aspect-square w-full object-cover"
                />
                <figcaption className="space-y-1 p-2 text-xs text-celebr8-muted">
                  <p className="uppercase">{m.type.replaceAll("_", " ")}</p>
                  {m.prompt && (
                    <p className="line-clamp-3 whitespace-pre-wrap text-celebr8-text">
                      {m.prompt}
                    </p>
                  )}
                </figcaption>
              </figure>
            ))}
        </div>
      </section>

      <section className="flex flex-wrap gap-2 border-t border-celebr8-primary/10 pt-8">
        <button
          type="button"
          className="rounded-md bg-celebr8-primary px-3 py-2 text-sm text-white"
          onClick={() => void action({ action: "approve" })}
        >
          Approve current version
        </button>
        <button
          type="button"
          className="rounded-md border px-3 py-2 text-sm"
          onClick={() =>
            void action({
              action: "reject",
              comments: "Does not match brand tone",
            })
          }
        >
          Reject
        </button>
        <button
          type="button"
          className="rounded-md border px-3 py-2 text-sm"
          onClick={() =>
            void action({
              action: "schedule",
              contentVersionId: currentVersionId,
            })
          }
        >
          Schedule (requires approval + PUBLISHING_ENABLED)
        </button>
      </section>

      {message && <p className="text-sm text-celebr8-muted">{message}</p>}

      <section id="versions" className="space-y-3 border-t border-celebr8-primary/10 pt-8">
        <h2 className="text-xl font-semibold text-celebr8-dark">Caption versions</h2>
        <ul className="space-y-3">
          {versions.map((v) => (
            <li
              key={v.id}
              className="rounded border border-celebr8-primary/15 bg-celebr8-surface p-4 text-sm"
            >
              <p className="text-xs uppercase text-celebr8-muted">
                v{v.versionNumber} · {v.source.replaceAll("_", " ")}
                {currentVersionId === v.id ? " · current" : ""}
              </p>
              <p className="mt-2 whitespace-pre-wrap">{v.caption}</p>
            </li>
          ))}
          {!versions.length && (
            <li className="text-sm text-celebr8-muted">No versions yet.</li>
          )}
        </ul>
      </section>

      <section className="space-y-2 border-t border-celebr8-primary/10 pt-8">
        <h2 className="text-xl font-semibold text-celebr8-dark">
          Zoho review packages
        </h2>
        <ul className="space-y-1 text-sm text-celebr8-muted">
          {reviews.map((r) => (
            <li key={asText(r.id)}>
              {asText(r.status)} ·{" "}
              <a
                className="text-celebr8-primary underline"
                href={asText(r.zohoReviewUrl, "#")}
              >
                review link
              </a>
            </li>
          ))}
          {!reviews.length && <li>None yet.</li>}
        </ul>
      </section>
    </main>
  );
}
