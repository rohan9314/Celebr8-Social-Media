"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

export default function InitiativeDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/initiatives/${params.id}`);
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed");
      return;
    }
    setData(json.initiative);
  }, [params.id]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [load]);

  async function runWorker() {
    setBusy(true);
    await fetch("/api/workflow/health", { method: "POST" });
    await load();
    setBusy(false);
  }

  async function approveStrategy() {
    setBusy(true);
    await fetch(`/api/initiatives/${params.id}/approve-strategy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    await runWorker();
    setBusy(false);
  }

  if (error) {
    return <p className="p-8 text-red-600">{error}</p>;
  }
  if (!data) {
    return <p className="p-8 text-celebr8-muted">Loading…</p>;
  }

  const briefs = (data.contentBriefs as Array<Record<string, unknown>>) ?? [];
  const strategy = data.strategy as Record<string, unknown> | null;
  const audits = (data.auditEvents as Array<Record<string, unknown>>) ?? [];

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/initiatives" className="text-sm text-celebr8-primary">
            ← Initiatives
          </Link>
          <h1 className="mt-2 text-3xl font-bold text-celebr8-dark">
            {String(data.name)}
          </h1>
          <p className="text-sm uppercase text-celebr8-muted">
            {String(data.status)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runWorker()}
            className="rounded-md border px-3 py-2 text-sm"
          >
            Process jobs
          </button>
          {strategy?.status === "awaiting_approval" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void approveStrategy()}
              className="rounded-md bg-celebr8-primary px-3 py-2 text-sm text-white"
            >
              Approve strategy
            </button>
          )}
        </div>
      </div>

      <section className="rounded-lg border border-celebr8-primary/15 bg-celebr8-surface p-4">
        <h2 className="font-semibold text-celebr8-dark">Request</h2>
        <p className="mt-2 text-sm">{String(data.objective)}</p>
        <p className="mt-2 text-sm text-celebr8-muted">
          {String(data.primaryMessage)}
        </p>
      </section>

      {strategy && (
        <section className="rounded-lg border border-celebr8-primary/15 bg-celebr8-surface p-4">
          <h2 className="font-semibold text-celebr8-dark">
            Campaign strategy ({String(strategy.status)})
          </h2>
          <p className="mt-2 text-sm font-medium">{String(strategy.centralIdea)}</p>
          <p className="mt-2 text-sm text-celebr8-muted">
            {String(strategy.campaignNarrative)}
          </p>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-semibold text-celebr8-dark">Content</h2>
        <div className="space-y-3">
          {briefs.map((brief) => (
            <Link
              key={String(brief.id)}
              href={`/initiatives/${params.id}/content/${brief.id}`}
              className="block rounded-lg border border-celebr8-primary/15 bg-white p-4"
            >
              <div className="flex justify-between gap-2">
                <span className="font-medium">{String(brief.title)}</span>
                <span className="text-xs uppercase text-celebr8-muted">
                  {String(brief.status)}
                </span>
              </div>
              <p className="mt-1 text-xs text-celebr8-muted">
                {String(brief.platform)} · {String(brief.contentType)}
              </p>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 font-semibold text-celebr8-dark">Audit log</h2>
        <ul className="space-y-1 text-xs text-celebr8-muted">
          {audits.slice(0, 30).map((a) => (
            <li key={String(a.id)}>
              {String(a.createdAt)} · {String(a.eventType)} · {String(a.source)}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
