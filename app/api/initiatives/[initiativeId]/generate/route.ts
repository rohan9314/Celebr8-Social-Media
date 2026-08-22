import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs/queue";
import { featureFlags } from "@/lib/config/featureFlags";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Kick (or resume) generation for an initiative.
 * Returns quickly so the UI stays responsive; heavy work continues via after().
 */
export async function POST(
  _req: Request,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }

  const { initiativeId } = await ctx.params;
  const initiative = await prisma.initiative.findUnique({
    where: { id: initiativeId },
    include: {
      strategy: true,
      contentBriefs: { select: { id: true } },
      jobs: {
        where: { status: { in: ["pending", "running", "failed"] } },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });

  if (!initiative) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Ensure strategy job exists / is re-queued if it failed.
  if (!initiative.strategy) {
    await enqueueJob({
      type: "GENERATE_CAMPAIGN_STRATEGY",
      initiativeId,
      payload: { initiativeId },
      idempotencyKey: `strategy:${initiativeId}`,
    });
  } else if (
    initiative.strategy.status === "approved" &&
    initiative.contentBriefs.length === 0
  ) {
    await enqueueJob({
      type: "GENERATE_CONTENT_BRIEFS",
      initiativeId,
      payload: { initiativeId },
      idempotencyKey: `briefs:${initiativeId}`,
    });
  }

  // Re-queue failed / stuck media pipelines so Retry works from the UI.
  const briefsNeedingMedia = await prisma.contentBrief.findMany({
    where: {
      initiativeId,
      status: {
        in: [
          "queued",
          "brief_created",
          "generating_images",
          "composing_slides",
          "rendering",
          "failed",
        ],
      },
      contentType: { not: "text_post" },
    },
    select: { id: true, status: true },
  });
  for (const brief of briefsNeedingMedia) {
    if (brief.status === "failed") {
      await prisma.contentBrief.update({
        where: { id: brief.id },
        data: { status: "queued", errorMessage: null },
      });
    }
    await enqueueJob({
      type: "GENERATE_CONTENT_PIPELINE",
      initiativeId,
      payload: { contentBriefId: brief.id },
      idempotencyKey: `pipeline:${brief.id}`,
    });
  }

  // Unstick any currently running jobs for this initiative.
  await prisma.job.updateMany({
    where: { initiativeId, status: "running" },
    data: {
      status: "pending",
      nextRunAt: new Date(),
      errorMessage: "Requeued for generation",
    },
  });

  const { drainAndMaybeContinue } = await import("@/lib/jobs/drain");

  // Never await long image/LLM jobs in the HTTP response — that made the UI hang.
  after(async () => {
    try {
      const result = await drainAndMaybeContinue({
        maxJobs: Number(process.env.JOB_DRAIN_MAX_JOBS ?? "10") || 10,
        budgetMs: Number(process.env.JOB_DRAIN_BUDGET_MS ?? "45000") || 45000,
        hop: 0,
      });
      console.info(
        JSON.stringify({
          event: "web_generate_after_drain",
          initiativeId,
          processed: result.processed,
          hasMore: result.hasMore,
          continuationScheduled: result.continuationScheduled,
          stoppedReason: result.stoppedReason,
          elapsedMs: result.elapsedMs,
        }),
      );
    } catch (error) {
      console.error(
        "[generate] background drain failed:",
        error instanceof Error ? error.message : error,
      );
    }
  });

  const refreshed = await prisma.initiative.findUnique({
    where: { id: initiativeId },
    include: {
      strategy: { select: { status: true, centralIdea: true } },
      _count: { select: { contentBriefs: true } },
      jobs: {
        where: { status: { in: ["pending", "running", "failed"] } },
        select: { id: true, type: true, status: true, errorMessage: true },
        take: 10,
      },
    },
  });

  return NextResponse.json({
    processed: 0,
    kicked: true,
    initiative: refreshed,
  });
}
