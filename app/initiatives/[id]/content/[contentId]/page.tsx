"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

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

  if (!content) return <p className="p-8">Loading…</p>;

  const slideshow = content.slideshow as
    | { slides: Array<Record<string, unknown>> }
    | null
    | undefined;
  const versions = (content.versions as Array<Record<string, unknown>>) ?? [];
  const reviews = (content.reviewPackages as Array<Record<string, unknown>>) ?? [];
  const currentVersionId = content.currentVersionId as string | null;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <Link
        href={`/initiatives/${params.id}`}
        className="text-sm text-celebr8-primary"
      >
        ← Initiative
      </Link>
      <h1 className="text-3xl font-bold text-celebr8-dark">
        {String(content.title)}
      </h1>
      <p className="text-sm uppercase text-celebr8-muted">
        {String(content.status)} · {String(content.platform)}
      </p>

      <section className="rounded-lg border bg-celebr8-surface p-4">
        <h2 className="font-semibold">Caption</h2>
        <p className="mt-2 whitespace-pre-wrap text-sm">{String(content.caption)}</p>
      </section>

      {slideshow && (
        <section>
          <h2 className="mb-3 font-semibold">Slides</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {slideshow.slides.map((slide) => (
              <div
                key={String(slide.id)}
                className="rounded-lg border bg-white p-3 text-sm"
              >
                <p className="font-medium">
                  #{String(slide.slideNumber)} · {String(slide.purpose)}
                </p>
                <p className="mt-1 text-celebr8-muted">
                  {String(slide.overlayText ?? "")}
                </p>
                <p className="mt-2 text-xs uppercase text-celebr8-muted">
                  {String(slide.generationStatus)}
                </p>
                <button
                  type="button"
                  className="mt-2 text-xs text-celebr8-primary underline"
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
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-wrap gap-2">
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

      {message && (
        <p className="text-sm text-celebr8-muted">{message}</p>
      )}

      <section>
        <h2 className="mb-2 font-semibold">Versions</h2>
        <ul className="text-sm text-celebr8-muted">
          {versions.map((v) => (
            <li key={String(v.id)}>
              v{String(v.versionNumber)} · {String(v.source)} · {String(v.id)}
              {currentVersionId === v.id ? " (current)" : ""}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Zoho review packages</h2>
        <ul className="text-sm text-celebr8-muted">
          {reviews.map((r) => (
            <li key={String(r.id)}>
              {String(r.status)} ·{" "}
              <a
                className="text-celebr8-primary underline"
                href={String(r.zohoReviewUrl ?? "#")}
              >
                review link
              </a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
