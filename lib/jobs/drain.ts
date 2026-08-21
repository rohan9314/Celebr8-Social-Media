import { prisma } from "@/lib/db";
import { runWorkerOnce } from "@/lib/jobs/worker";

export interface DrainResult {
  processed: number;
  hasMore: boolean;
  elapsedMs: number;
  stoppedReason: "empty" | "max_jobs" | "budget";
}

/**
 * Process pending jobs until the queue is empty, maxJobs is hit, or the time
 * budget is exhausted. Never loops forever.
 */
export async function drainQueuedJobs(options?: {
  maxJobs?: number;
  budgetMs?: number;
}): Promise<DrainResult> {
  const maxJobs = Math.min(
    40,
    Math.max(
      1,
      options?.maxJobs ?? (Number(process.env.JOB_DRAIN_MAX_JOBS ?? "12") || 12),
    ),
  );
  const budgetMs = Math.min(
    55_000,
    Math.max(
      100,
      options?.budgetMs ??
        (Number(process.env.JOB_DRAIN_BUDGET_MS ?? "45000") || 45000),
    ),
  );
  const started = Date.now();
  let processed = 0;

  while (processed < maxJobs) {
    if (Date.now() - started >= budgetMs) {
      return {
        processed,
        hasMore: await hasWorkRemaining(),
        elapsedMs: Date.now() - started,
        stoppedReason: "budget",
      };
    }
    const did = await runWorkerOnce();
    if (!did) {
      return {
        processed,
        hasMore: false,
        elapsedMs: Date.now() - started,
        stoppedReason: "empty",
      };
    }
    processed += 1;
  }

  return {
    processed,
    hasMore: await hasWorkRemaining(),
    elapsedMs: Date.now() - started,
    stoppedReason: "max_jobs",
  };
}

/** Pending-due jobs, or stale running jobs that claimNext will recover. */
export async function hasWorkRemaining(): Promise<boolean> {
  const now = new Date();
  const pending = await prisma.job.count({
    where: { status: "pending", nextRunAt: { lte: now } },
  });
  if (pending > 0) return true;

  const staleMs = Number(process.env.JOB_STALE_MS ?? String(3 * 60_000));
  const staleBefore = new Date(Date.now() - staleMs);
  const staleRunning = await prisma.job.count({
    where: { status: "running", startedAt: { lt: staleBefore } },
  });
  return staleRunning > 0;
}

/**
 * Start another serverless invocation to continue draining.
 * Fire-and-forget with waitUntil when available so the request leaves before
 * this invocation exits.
 */
export async function scheduleJobDrainContinuation(hop: number): Promise<void> {
  const maxHops = Math.min(
    40,
    Math.max(1, Number(process.env.JOB_DRAIN_MAX_HOPS ?? "20")),
  );
  if (hop >= maxHops) {
    console.warn(
      JSON.stringify({
        event: "job_drain_hop_limit",
        hop,
        maxHops,
        note: "Daily recovery cron will pick up any remaining jobs",
      }),
    );
    return;
  }

  const base = (process.env.APP_BASE_URL ?? "").replace(/\/$/, "");
  if (!base) {
    console.warn("[jobs] APP_BASE_URL unset; cannot schedule drain continuation");
    return;
  }

  const secret = process.env.CRON_SECRET ?? "";
  const url = `${base}/api/cron/process-jobs?max=12&hop=${hop + 1}`;

  console.info(
    JSON.stringify({
      event: "job_drain_continuation_scheduled",
      hop: hop + 1,
      urlPath: "/api/cron/process-jobs",
    }),
  );

  const request = fetch(url, {
    method: "GET",
    headers: secret ? { Authorization: `Bearer ${secret}` } : {},
    cache: "no-store",
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(
        `[jobs] continuation hop ${hop + 1} failed: ${res.status} ${text.slice(0, 200)}`,
      );
    }
  });

  try {
    const vercelFns = await import("@vercel/functions");
    if (typeof vercelFns.waitUntil === "function") {
      vercelFns.waitUntil(request);
      return;
    }
  } catch {
    // @vercel/functions optional outside Vercel
  }

  // Give the outbound request time to leave this isolate.
  await Promise.race([
    request,
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
}

/**
 * Drain now; if work remains, schedule another hop (not an infinite loop —
 * hop-capped).
 */
export async function drainAndMaybeContinue(options?: {
  maxJobs?: number;
  budgetMs?: number;
  hop?: number;
}): Promise<DrainResult & { continuationScheduled: boolean }> {
  const hop = options?.hop ?? 0;
  const result = await drainQueuedJobs({
    maxJobs: options?.maxJobs,
    budgetMs: options?.budgetMs,
  });

  let continuationScheduled = false;
  if (result.hasMore) {
    await scheduleJobDrainContinuation(hop);
    continuationScheduled = true;
  }

  return { ...result, continuationScheduled };
}
