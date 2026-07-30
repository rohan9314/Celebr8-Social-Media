"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface InitiativeRow {
  id: string;
  name: string;
  status: string;
  platformsJson: string;
  campaignStartDate: string | null;
  campaignEndDate: string | null;
  createdAt: string;
  strategy?: { status: string; centralIdea: string } | null;
  _count: { contentBriefs: number; approvalEvents: number };
}

export default function InitiativesPage() {
  const [initiatives, setInitiatives] = useState<InitiativeRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function load() {
    const res = await fetch("/api/initiatives");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load");
      return;
    }
    setInitiatives(data.initiatives);
  }

  useEffect(() => {
    void load();
  }, []);

  async function createSample() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/initiatives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Mother's Day Memory Campaign",
          objective:
            "Encourage families to create digital celebrations for mothers and grandmothers.",
          targetAudience: ["Adults ages 30–55 with aging parents"],
          primaryMessage:
            "Preserving someone's stories is one of the most meaningful gifts one can give.",
          platforms: ["instagram", "facebook", "linkedin"],
          tones: ["Warm", "emotional", "hopeful"],
          callToAction: "Start preserving at Celebr8.life",
          requestedDeliverables: {
            slideshowVideos: 3,
            imagePosts: 4,
            carouselPosts: 0,
            textPosts: 2,
          },
          strategyApprovalRequired: false,
          createdFrom: "web",
          idempotencyKey: `web-sample-${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Create failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Create failed");
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-wide text-celebr8-primary">
            Celebr8.life
          </p>
          <h1 className="text-3xl font-bold text-celebr8-dark">Initiatives</h1>
          <p className="mt-1 text-sm text-celebr8-muted">
            AI social-content workflow — strategy, slideshows, Zoho review, human approval.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/social-generator"
            className="rounded-md border border-celebr8-primary/20 px-3 py-2 text-sm"
          >
            Legacy generator
          </Link>
          <button
            type="button"
            onClick={() => void createSample()}
            disabled={creating}
            className="rounded-md bg-celebr8-primary px-3 py-2 text-sm text-white disabled:opacity-60"
          >
            {creating ? "Creating…" : "Create sample initiative"}
          </button>
        </div>
      </div>

      {error && (
        <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="space-y-3">
        {initiatives.map((item) => (
          <Link
            key={item.id}
            href={`/initiatives/${item.id}`}
            className="block rounded-lg border border-celebr8-primary/15 bg-celebr8-surface p-4 hover:border-celebr8-primary/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-celebr8-dark">
                {item.name}
              </h2>
              <span className="rounded bg-celebr8-bg px-2 py-1 text-xs uppercase text-celebr8-muted">
                {item.status}
              </span>
            </div>
            <p className="mt-1 text-sm text-celebr8-muted">
              {(JSON.parse(item.platformsJson) as string[]).join(", ")} ·{" "}
              {item._count.contentBriefs} content · {item._count.approvalEvents}{" "}
              approvals
            </p>
            {item.strategy && (
              <p className="mt-2 text-sm text-celebr8-dark">
                Strategy ({item.strategy.status}): {item.strategy.centralIdea}
              </p>
            )}
          </Link>
        ))}
        {!initiatives.length && !error && (
          <p className="text-sm text-celebr8-muted">
            No initiatives yet. Create a sample or submit via Slack{" "}
            <code>/celebr8-initiative</code>.
          </p>
        )}
      </div>
    </main>
  );
}
