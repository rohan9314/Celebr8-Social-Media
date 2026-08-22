"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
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
  mimeType?: string | null;
  prompt?: string | null;
  slideId?: string | null;
};

const MEDIA_IN_PROGRESS = new Set([
  "queued",
  "generating_images",
  "composing_slides",
  "rendering",
  "brief_created",
]);

function briefNeedsMediaWork(b: BriefRow): boolean {
  return MEDIA_IN_PROGRESS.has(b.status);
}

type VersionRow = {
  id: string;
  versionNumber: number;
  caption: string;
  hashtagsJson?: string;
  source: string;
};

type BriefRow = {
  id: string;
  title: string;
  status: string;
  platform: string;
  contentType: string;
  requiredMedium?: string;
  convertCarouselToVideo?: boolean;
  objective: string;
  targetAudience: string;
  coreMessage: string;
  callToAction?: string | null;
  caption: string;
  hashtagsJson?: string;
  errorMessage?: string | null;
  currentVersionId?: string | null;
  slideshow?: { slides: SlideRow[]; voiceoverJson?: string; musicJson?: string; visualStyleJson?: string } | null;
  versions?: VersionRow[];
  mediaAssets?: MediaRow[];
};

type StrategyRow = {
  status: string;
  centralIdea: string;
  campaignNarrative: string;
  contentPillarsJson?: string;
  visualDirectionJson?: string;
  platformStrategyJson?: string;
  sequencingJson?: string;
  risksJson?: string;
  brandGuidance?: string | null;
  hermesModel?: string | null;
  rawResponse?: string | null;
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

function ListBlock({ items }: { items: unknown[] }) {
  if (!items.length) return <p className="text-sm text-celebr8-muted">None</p>;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((item, i) => (
        <li key={i}>
          {typeof item === "string"
            ? item
            : typeof item === "object" && item !== null
              ? asText(
                  (item as { name?: string; title?: string; pillar?: string; description?: string })
                    .name ??
                    (item as { title?: string }).title ??
                    (item as { pillar?: string }).pillar ??
                    (item as { description?: string }).description ??
                    "—",
                )
              : asText(item)}
        </li>
      ))}
    </ul>
  );
}

function PlatformStrategyList({
  items,
  selectedPlatforms,
}: {
  items: unknown[];
  selectedPlatforms: string[];
}) {
  const rows = items
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object"),
    )
    .filter((item) => {
      const platform = String(item.platform ?? "");
      if (!selectedPlatforms.length) return true;
      return selectedPlatforms.includes(platform);
    });

  if (!rows.length) {
    return <p className="text-sm text-celebr8-muted">None for selected platforms</p>;
  }

  return (
    <ul className="space-y-3">
      {rows.map((row) => {
        const formats = Array.isArray(row.recommendedFormats)
          ? (row.recommendedFormats as string[]).map((f) => f.replaceAll("_", " "))
          : [];
        return (
          <li
            key={String(row.platform)}
            className="rounded border border-celebr8-primary/10 bg-white px-3 py-2 text-sm"
          >
            <p className="font-medium capitalize text-celebr8-dark">
              {String(row.platform).replaceAll("_", " ")}
            </p>
            {row.postingGuidance ? (
              <p className="mt-1 text-celebr8-muted">{String(row.postingGuidance)}</p>
            ) : null}
            {formats.length > 0 && (
              <p className="mt-1 text-xs text-celebr8-muted">
                Formats: {formats.join(", ")}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function VisualDirectionBlock({ value }: { value: Record<string, unknown> }) {
  const style = asText(value.style, "");
  const lighting = asText(value.lighting, "");
  const colorMood = asText(value.colorMood, "");
  const consistency = asText(value.consistencyPrompt, "");
  const subjects = Array.isArray(value.recurringSubjects)
    ? (value.recurringSubjects as string[])
    : [];

  if (!style && !lighting && !colorMood && !consistency && !subjects.length) {
    return null;
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {style && <Field label="Style">{style}</Field>}
      {lighting && <Field label="Lighting">{lighting}</Field>}
      {colorMood && <Field label="Color mood">{colorMood}</Field>}
      {subjects.length > 0 && (
        <Field label="Recurring subjects">
          <ListBlock items={subjects} />
        </Field>
      )}
      {consistency && (
        <div className="sm:col-span-2">
          <Field label="Consistency guidance">{consistency}</Field>
        </div>
      )}
    </div>
  );
}

export default function InitiativeDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genNote, setGenNote] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [expandedReady, setExpandedReady] = useState(false);
  const kickStarted = useRef(false);

  const load = useCallback(async () => {
    if (!params.id) return null;
    const res = await fetch(`/api/initiatives/${params.id}`);
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed");
      // Stop treating a missing initiative as "still generating".
      if (res.status === 404) {
        setGenerating(false);
        setGenNote(null);
      }
      return null;
    }
    setError(null);
    setData(json.initiative);
    return json.initiative as Record<string, unknown>;
  }, [params.id]);

  const kickGeneration = useCallback(async () => {
    if (!params.id) return;
    setGenerating(true);
    setGenNote("Generating your content…");
    try {
      const res = await fetch(`/api/initiatives/${params.id}/generate`, {
        method: "POST",
      });
      const json = await res.json();
      if (res.status === 404) {
        setError(json.error ?? "Initiative not found");
        setGenNote(null);
        return;
      }
      if (!res.ok) {
        setGenNote(json.error ?? "Generation hit a snag — retrying…");
      } else {
        setGenNote("Still generating captions and media…");
      }
      await load();
    } catch {
      setGenNote("Generation interrupted — retrying…");
    } finally {
      setGenerating(false);
    }
  }, [params.id, load]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const initiative = await load();
      if (cancelled || !initiative || kickStarted.current) return;
      const briefs = (initiative.contentBriefs as BriefRow[] | undefined) ?? [];
      const strategy = initiative.strategy as StrategyRow | null;
      const needsWork =
        !strategy ||
        briefs.length === 0 ||
        briefs.some((b) => briefNeedsMediaWork(b));
      if (needsWork) {
        kickStarted.current = true;
        void kickGeneration();
      }
    })();
    const t = setInterval(() => {
      // Don't hammer a missing initiative.
      if (error === "Not found") return;
      void load();
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [load, kickGeneration, kickStarted, error]);

  useEffect(() => {
    if (!data || expandedReady) return;
    const briefs = (data.contentBriefs as BriefRow[]) ?? [];
    if (!briefs.length) return;
    setExpandedIds(new Set(briefs.map((b) => b.id)));
    setExpandedReady(true);
  }, [data, expandedReady]);

  // Keep kicking while content is still missing / in progress.
  useEffect(() => {
    if (!data || error === "Not found") return;
    const briefs = (data.contentBriefs as BriefRow[]) ?? [];
    const strategy = data.strategy as StrategyRow | null;
    const stillWorking =
      !strategy ||
      briefs.length === 0 ||
      briefs.some((b) => briefNeedsMediaWork(b));
    if (!stillWorking || generating) return;
    const t = setTimeout(() => void kickGeneration(), 2500);
    return () => clearTimeout(t);
  }, [data, generating, kickGeneration, error]);

  async function approveStrategy() {
    setBusy(true);
    await fetch(`/api/initiatives/${params.id}/approve-strategy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    await kickGeneration();
    setBusy(false);
  }

  function toggleBrief(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (error) {
    return <p className="p-8 text-red-600">{error}</p>;
  }
  if (!data) {
    return <p className="p-8 text-celebr8-muted">Loading…</p>;
  }

  const briefs = (data.contentBriefs as BriefRow[]) ?? [];
  const strategy = data.strategy as StrategyRow | null;
  const audits = (data.auditEvents as Array<Record<string, unknown>>) ?? [];
  const platforms = parseJsonField<string[]>(data.platformsJson, []);
  const tones = parseJsonField<string[]>(data.tonesJson, []);
  const audience = parseJsonField<string[]>(data.targetAudienceJson, []);
  const pillars = parseJsonField<unknown[]>(strategy?.contentPillarsJson, []);
  const visualDirection = parseJsonField<Record<string, unknown>>(
    strategy?.visualDirectionJson,
    {},
  );
  const platformStrategy = parseJsonField<unknown[]>(
    strategy?.platformStrategyJson,
    [],
  );
  const sequencing = parseJsonField<unknown[]>(strategy?.sequencingJson, []);
  const risks = parseJsonField<unknown[]>(strategy?.risksJson, []);
  const stillGenerating =
    generating ||
    !strategy ||
    briefs.length === 0 ||
    briefs.some((b) => briefNeedsMediaWork(b));
  const hasFailures = briefs.some(
    (b) => b.status === "failed" || Boolean(b.errorMessage),
  );

  return (
    <main className="mx-auto max-w-5xl space-y-10 px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/initiatives" className="text-sm text-celebr8-primary">
            ← Initiatives
          </Link>
          <h1 className="mt-2 text-3xl font-bold text-celebr8-dark">
            {asText(data.name)}
          </h1>
          <p className="mt-1 text-sm text-celebr8-muted">
            {stillGenerating
              ? "Generating your content…"
              : hasFailures
                ? "Some content failed — see errors below"
                : `${briefs.length} content piece${briefs.length === 1 ? "" : "s"} ready`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {strategy?.status === "awaiting_approval" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void approveStrategy()}
              className="rounded-md bg-celebr8-primary px-3 py-2 text-sm text-white"
            >
              Approve & continue
            </button>
          )}
          {hasFailures && !stillGenerating && (
            <button
              type="button"
              disabled={generating}
              onClick={() => void kickGeneration()}
              className="rounded-md border border-celebr8-primary px-3 py-2 text-sm text-celebr8-primary"
            >
              Retry generation
            </button>
          )}
        </div>
      </div>

      {stillGenerating && (
        <div className="flex items-center gap-3 rounded-lg border border-celebr8-primary/20 bg-celebr8-primary/5 px-4 py-3 text-sm text-celebr8-dark">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-celebr8-primary border-t-transparent" />
          {genNote ??
            "Writing strategy, captions, and media (stills, carousels, or slideshow video as required). This can take a couple of minutes."}
        </div>
      )}

      {hasFailures && !stillGenerating && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Media generation failed for one or more pieces. Expand a piece below to
          see the error, then use Retry generation.
        </div>
      )}

      <nav className="flex flex-wrap gap-3 border-b border-celebr8-primary/15 pb-3 text-sm">
        <a href="#content" className="text-celebr8-primary">
          Content ({briefs.length})
        </a>
        <a href="#request" className="text-celebr8-primary">
          Brief
        </a>
        {strategy ? (
          <a href="#strategy" className="text-celebr8-primary">
            Strategy
          </a>
        ) : null}
      </nav>

      <section id="content" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-celebr8-dark">
              Your generated content
            </h2>
            <p className="mt-1 text-sm text-celebr8-muted">
              Captions, stills, carousels, and slideshow videos for this campaign.
            </p>
          </div>
          {briefs.length > 0 && (
            <button
              type="button"
              className="text-sm text-celebr8-primary"
              onClick={() =>
                setExpandedIds(
                  expandedIds.size === briefs.length
                    ? new Set()
                    : new Set(briefs.map((b) => b.id)),
                )
              }
            >
              {expandedIds.size === briefs.length ? "Collapse all" : "Expand all"}
            </button>
          )}
        </div>

        {!briefs.length && (
          <p className="rounded border border-dashed border-celebr8-primary/25 bg-celebr8-surface p-6 text-sm text-celebr8-muted">
            {stillGenerating
              ? "Content will show up here as soon as generation finishes."
              : "No content yet. Refresh or create a new initiative."}
          </p>
        )}

        <div className="space-y-4">
          {briefs.map((brief, index) => {
            const open = expandedIds.has(brief.id);
            const hashtags = parseJsonField<string[]>(brief.hashtagsJson, []);
            const slides = brief.slideshow?.slides ?? [];
            const versions = brief.versions ?? [];
            const media = brief.mediaAssets ?? [];
            const videoAsset =
              media.find(
                (m) =>
                  (m.type === "slideshow_video" ||
                    Boolean(m.mimeType?.startsWith("video/"))) &&
                  m.publicUrl,
              ) ?? null;
            const isVideoMedium =
              brief.requiredMedium === "slideshow_video" ||
              brief.contentType === "slideshow_video" ||
              (brief.requiredMedium === "carousel" &&
                Boolean(brief.convertCarouselToVideo));
            const preview =
              videoAsset ??
              media.find(
                (m) =>
                  (m.type === "thumbnail" ||
                    m.type === "composed_slide" ||
                    m.type === "raw_generated_image" ||
                    m.type === "generated_image") &&
                  m.publicUrl,
              ) ??
              media.find((m) => Boolean(m.publicUrl));
            const voiceover = parseJsonField<Record<string, unknown>>(
              brief.slideshow?.voiceoverJson,
              {},
            );
            const currentVersion = versions.find((v) => v.id === brief.currentVersionId);

            return (
              <article
                key={brief.id}
                id={`content-${brief.id}`}
                className="overflow-hidden rounded-lg border border-celebr8-primary/15 bg-celebr8-surface"
              >
                <button
                  type="button"
                  onClick={() => toggleBrief(brief.id)}
                  className="flex w-full items-start justify-between gap-4 px-4 py-4 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-celebr8-primary">
                      Piece {index + 1} of {briefs.length}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold text-celebr8-dark">
                      {brief.title}
                    </h3>
                    <p className="mt-1 text-xs uppercase text-celebr8-muted">
                      {brief.platform} ·{" "}
                      {(brief.requiredMedium ?? brief.contentType).replaceAll(
                        "_",
                        " ",
                      )}{" "}
                      · {brief.status.replaceAll("_", " ")}
                      {brief.requiredMedium === "still_image" ||
                      brief.contentType === "single_image"
                        ? " · no video"
                        : brief.requiredMedium === "carousel" ||
                            brief.contentType === "carousel"
                          ? brief.convertCarouselToVideo
                            ? " · carousel→video"
                            : " · carousel images"
                          : slides.length
                            ? ` · ${slides.length} slides`
                            : ""}
                    </p>
                    {!open && brief.caption && (
                      <p className="mt-2 line-clamp-2 text-sm text-celebr8-muted">
                        {brief.caption}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {videoAsset?.publicUrl && isVideoMedium ? (
                      <video
                        muted
                        playsInline
                        preload="metadata"
                        className="h-14 w-14 rounded object-cover bg-black"
                        src={videoAsset.publicUrl}
                      />
                    ) : preview?.publicUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={preview.publicUrl}
                        alt=""
                        className="h-14 w-14 rounded object-cover"
                      />
                    ) : briefNeedsMediaWork(brief) ? (
                      <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-celebr8-primary border-t-transparent" />
                    ) : brief.status === "failed" ? (
                      <span className="text-xs text-red-600">Failed</span>
                    ) : null}
                    <span className="text-sm text-celebr8-muted">
                      {open ? "Hide" : "Show"}
                    </span>
                  </div>
                </button>

                {open && (
                  <div className="space-y-6 border-t border-celebr8-primary/10 px-4 py-5">
                    {brief.errorMessage && (
                      <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                        {brief.errorMessage}
                      </p>
                    )}

                    {videoAsset?.publicUrl && isVideoMedium && (
                      <div>
                        <h4 className="mb-3 text-sm font-semibold text-celebr8-dark">
                          Slideshow video
                        </h4>
                        <video
                          controls
                          playsInline
                          className="max-h-96 w-full rounded border border-celebr8-primary/15 bg-black"
                          src={videoAsset.publicUrl}
                          poster={
                            media.find((m) => m.type === "thumbnail")?.publicUrl ??
                            undefined
                          }
                        />
                        <p className="mt-2 text-xs text-celebr8-muted">
                          Playable MP4 generated from the ordered slides below.
                        </p>
                      </div>
                    )}

                    {isVideoMedium &&
                      !videoAsset?.publicUrl &&
                      brief.status === "failed" && (
                        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                          Slideshow video was not produced.{" "}
                          {brief.errorMessage ?? "See generation error above."}
                        </p>
                      )}

                    {isVideoMedium &&
                      !videoAsset?.publicUrl &&
                      briefNeedsMediaWork(brief) && (
                        <p className="text-sm text-celebr8-muted">
                          Stitching slideshow video…
                        </p>
                      )}

                    <div>
                      <h4 className="mb-3 text-sm font-semibold text-celebr8-dark">
                        AI brief
                      </h4>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Objective">{brief.objective}</Field>
                        <Field label="Target audience">{brief.targetAudience}</Field>
                        <Field label="Core message">{brief.coreMessage}</Field>
                        <Field label="Call to action">
                          {asText(brief.callToAction)}
                        </Field>
                      </div>
                    </div>

                    <Field label="Caption (generated)">
                      {brief.caption || "No caption yet"}
                    </Field>

                    {hashtags.length > 0 && (
                      <Field label="Hashtags">
                        <div className="flex flex-wrap gap-1">
                          {hashtags.map((tag) => (
                            <Chip key={tag}>
                              {tag.startsWith("#") ? tag : `#${tag}`}
                            </Chip>
                          ))}
                        </div>
                      </Field>
                    )}

                    {currentVersion && currentVersion.caption !== brief.caption && (
                      <Field
                        label={`Current version caption (v${currentVersion.versionNumber})`}
                      >
                        {currentVersion.caption}
                      </Field>
                    )}

                    {typeof voiceover.script === "string" && voiceover.script && (
                      <Field label="Voiceover script">{String(voiceover.script)}</Field>
                    )}

                    {slides.length > 0 && (
                      <div>
                        <h4 className="mb-3 text-sm font-semibold text-celebr8-dark">
                          Slides & image prompts
                        </h4>
                        <div className="space-y-3">
                          {slides.map((slide) => {
                            const slideMedia = media.find(
                              (m) => m.slideId === slide.id && m.publicUrl,
                            );
                            return (
                              <div
                                key={slide.id}
                                className="grid gap-3 rounded border border-celebr8-primary/10 bg-white p-3 sm:grid-cols-[auto_1fr]"
                              >
                                {slideMedia?.publicUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={slideMedia.publicUrl}
                                    alt={`Slide ${slide.slideNumber}`}
                                    className="h-28 w-28 rounded object-cover"
                                  />
                                ) : (
                                  <div className="flex h-28 w-28 items-center justify-center rounded bg-celebr8-bg text-xs text-celebr8-muted">
                                    No image
                                  </div>
                                )}
                                <div className="space-y-2">
                                  <p className="text-sm font-medium text-celebr8-dark">
                                    Slide {slide.slideNumber}: {slide.purpose}
                                    <span className="ml-2 text-xs uppercase text-celebr8-muted">
                                      {slide.generationStatus}
                                    </span>
                                  </p>
                                  {slide.overlayText && (
                                    <Field label="Overlay text">
                                      {slide.overlayText}
                                    </Field>
                                  )}
                                  <Field label="Image prompt">
                                    {slide.imagePrompt}
                                  </Field>
                                  {slide.negativePrompt && (
                                    <Field label="Negative prompt">
                                      {slide.negativePrompt}
                                    </Field>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {versions.length > 0 && (
                      <div>
                        <h4 className="mb-2 text-sm font-semibold text-celebr8-dark">
                          Caption versions
                        </h4>
                        <ul className="space-y-3">
                          {versions.map((v) => (
                            <li
                              key={v.id}
                              className="rounded border border-celebr8-primary/10 bg-white p-3 text-sm"
                            >
                              <p className="text-xs uppercase text-celebr8-muted">
                                v{v.versionNumber} · {v.source.replaceAll("_", " ")}
                                {brief.currentVersionId === v.id ? " · current" : ""}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap">{v.caption}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pt-1">
                      <Link
                        href={`/initiatives/${params.id}/content/${brief.id}`}
                        className="text-sm font-medium text-celebr8-primary underline"
                      >
                        Open full content workspace →
                      </Link>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section id="request" className="space-y-4 border-t border-celebr8-primary/10 pt-10">
        <h2 className="text-xl font-semibold text-celebr8-dark">Your brief</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Objective">{asText(data.objective)}</Field>
          <Field label="Primary message">{asText(data.primaryMessage)}</Field>
          <Field label="Call to action">{asText(data.callToAction)}</Field>
          <Field label="Platforms">
            <div className="flex flex-wrap gap-1">
              {platforms.map((p) => (
                <Chip key={p}>{p}</Chip>
              ))}
            </div>
          </Field>
          <Field label="Audience">
            <ListBlock items={audience} />
          </Field>
          <Field label="Tones">
            <div className="flex flex-wrap gap-1">
              {tones.map((t) => (
                <Chip key={t}>{t}</Chip>
              ))}
            </div>
          </Field>
        </div>
      </section>

      {strategy && (
        <section id="strategy" className="space-y-4 border-t border-celebr8-primary/10 pt-10">
          <h2 className="text-xl font-semibold text-celebr8-dark">Strategy</h2>
          <Field label="Central idea">{strategy.centralIdea}</Field>
          <Field label="Campaign narrative">{strategy.campaignNarrative}</Field>
          {strategy.brandGuidance && (
            <Field label="Brand guidance">{strategy.brandGuidance}</Field>
          )}
          <div className="grid gap-6 sm:grid-cols-2">
            <Field label="Content pillars">
              <ListBlock items={pillars} />
            </Field>
            <Field label="Risks / watch-outs">
              <ListBlock items={risks} />
            </Field>
            <Field label="Platform guidance">
              <PlatformStrategyList
                items={platformStrategy}
                selectedPlatforms={platforms}
              />
            </Field>
            <Field label="Sequencing">
              <ListBlock items={sequencing} />
            </Field>
          </div>
          {Object.keys(visualDirection).length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-semibold text-celebr8-dark">
                Visual direction
              </h3>
              <VisualDirectionBlock value={visualDirection} />
            </div>
          )}
        </section>
      )}

      <section id="audit" className="border-t border-celebr8-primary/10 pt-8">
        <h2 className="mb-3 text-xl font-semibold text-celebr8-dark">Audit log</h2>
        <ul className="space-y-1 text-xs text-celebr8-muted">
          {audits.slice(0, 30).map((a) => (
            <li key={asText(a.id)}>
              {asText(a.createdAt)} · {asText(a.eventType)} · {asText(a.source)}
            </li>
          ))}
          {!audits.length && <li>No events yet.</li>}
        </ul>
      </section>
    </main>
  );
}
