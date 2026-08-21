"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CreateInitiativeForm from "@/components/CreateInitiativeForm";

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
  const router = useRouter();
  const [initiatives, setInitiatives] = useState<InitiativeRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  async function load() {
    const res = await fetch("/api/initiatives");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to load");
      return;
    }
    setInitiatives(data.initiatives);
    setSelected(new Set());
  }

  useEffect(() => {
    void load();
  }, []);

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected((prev) => {
      if (prev.size === initiatives.length) return new Set();
      return new Set(initiatives.map((item) => item.id));
    });
  }

  async function deleteSelected() {
    if (!selected.size) return;
    const count = selected.size;
    if (
      !window.confirm(
        `Delete ${count} initiative${count === 1 ? "" : "s"}? This removes content, media, and jobs permanently.`,
      )
    ) {
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const res = await fetch("/api/initiatives", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Delete failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  }

  async function deleteOne(id: string, name: string) {
    if (
      !window.confirm(
        `Delete “${name}”? This removes its content and generated media permanently.`,
      )
    ) {
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/initiatives/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Delete failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setDeleting(false);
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
            Choose a campaign type, then generate strategy, captions, slide
            images, and slideshow video.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/social-generator"
            className="rounded-md border border-celebr8-primary/20 px-3 py-2 text-sm"
          >
            Legacy generator
          </Link>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowCreate(true);
            }}
            className="rounded-md bg-celebr8-primary px-3 py-2 text-sm text-white"
          >
            New initiative
          </button>
        </div>
      </div>

      {error && (
        <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {initiatives.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-celebr8-muted">
            <input
              type="checkbox"
              checked={
                selected.size > 0 && selected.size === initiatives.length
              }
              onChange={toggleSelectAll}
              className="h-4 w-4 accent-celebr8-primary"
            />
            Select all ({selected.size} selected)
          </label>
          <button
            type="button"
            disabled={!selected.size || deleting}
            onClick={() => void deleteSelected()}
            className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50"
          >
            {deleting ? "Deleting…" : `Delete selected (${selected.size})`}
          </button>
        </div>
      )}

      <div className="space-y-3">
        {initiatives.map((item) => {
          const checked = selected.has(item.id);
          return (
            <div
              key={item.id}
              className={`flex gap-3 rounded-lg border bg-celebr8-surface p-4 ${
                checked
                  ? "border-celebr8-primary/40"
                  : "border-celebr8-primary/15"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleSelected(item.id)}
                className="mt-1 h-4 w-4 shrink-0 accent-celebr8-primary"
                aria-label={`Select ${item.name}`}
              />
              <Link
                href={`/initiatives/${item.id}`}
                className="min-w-0 flex-1 hover:opacity-90"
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
                  {item._count.contentBriefs} content ·{" "}
                  {item._count.approvalEvents} approvals ·{" "}
                  {new Date(item.createdAt).toLocaleString()}
                </p>
                {item.strategy && (
                  <p className="mt-2 text-sm text-celebr8-dark">
                    Strategy ({item.strategy.status}):{" "}
                    {item.strategy.centralIdea}
                  </p>
                )}
              </Link>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void deleteOne(item.id, item.name)}
                className="shrink-0 self-start rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Delete
              </button>
            </div>
          );
        })}
        {!initiatives.length && !error && (
          <p className="text-sm text-celebr8-muted">
            No initiatives yet. Click <strong>New initiative</strong> to pick a
            type and generate media, or submit via Slack{" "}
            <code>/celebr8-initiative</code>.
          </p>
        )}
      </div>

      <CreateInitiativeForm
        open={showCreate}
        creating={false}
        onClose={() => setShowCreate(false)}
        onError={(message) => setError(message || null)}
        onCreated={(id) => {
          setShowCreate(false);
          void load();
          router.push(`/initiatives/${id}`);
        }}
      />
    </main>
  );
}
