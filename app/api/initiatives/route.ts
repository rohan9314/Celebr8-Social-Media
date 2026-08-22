import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  createInitiative,
  deleteInitiatives,
} from "@/lib/workflow/initiativeService";
import { featureFlags } from "@/lib/config/featureFlags";
import type { WorkflowPlatform } from "@/lib/workflow/platforms";

export const runtime = "nodejs";
/** Background drain after create may run strategy + image jobs. */
export const maxDuration = 60;

/**
 * Kick media generation after the HTTP response so Create & generate media
 * returns immediately instead of hanging on Hermes/OpenAI.
 */
function kickBackgroundGeneration(): void {
  const run = async () => {
    try {
      const { drainAndMaybeContinue } = await import("@/lib/jobs/drain");
      const result = await drainAndMaybeContinue({
        maxJobs: Number(process.env.JOB_DRAIN_MAX_JOBS ?? "10") || 10,
        budgetMs: Number(process.env.JOB_DRAIN_BUDGET_MS ?? "45000") || 45000,
        hop: 0,
      });
      console.info(
        JSON.stringify({
          event: "web_create_after_drain",
          processed: result.processed,
          hasMore: result.hasMore,
          continuationScheduled: result.continuationScheduled,
          stoppedReason: result.stoppedReason,
          elapsedMs: result.elapsedMs,
        }),
      );
    } catch (error) {
      console.error(
        "[initiatives] background generation kick failed:",
        error instanceof Error ? error.message : error,
      );
    }
  };

  // Prefer Next.js after() so work survives the response on Vercel.
  after(() => {
    void run();
  });
}

export async function GET() {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }
  const initiatives = await prisma.initiative.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { contentBriefs: true, approvalEvents: true } },
      strategy: { select: { status: true, centralIdea: true } },
    },
  });
  return NextResponse.json({ initiatives });
}

export async function POST(req: NextRequest) {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }
  try {
    const body = await req.json();
    const initiative = await createInitiative({
      name: body.name,
      objective: body.objective,
      targetAudience: body.targetAudience ?? [],
      primaryMessage: body.primaryMessage,
      platforms: (body.platforms ?? []) as WorkflowPlatform[],
      campaignStartDate: body.campaignStartDate
        ? new Date(body.campaignStartDate)
        : null,
      campaignEndDate: body.campaignEndDate
        ? new Date(body.campaignEndDate)
        : null,
      tones: body.tones ?? [],
      callToAction: body.callToAction,
      requestedDeliverables: body.requestedDeliverables,
      sourceMaterials: body.sourceMaterials,
      specialInstructions: body.specialInstructions,
      strategyApprovalRequired: body.strategyApprovalRequired ?? true,
      createdFrom: body.createdFrom ?? "api",
      createdByUserId: body.createdByUserId,
      idempotencyKey: body.idempotencyKey,
    });

    // Do not await Hermes/image work here — that made Create & generate hang.
    kickBackgroundGeneration();

    return NextResponse.json({ initiative, processed: 0 }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: 400 },
    );
  }
}

/** Bulk delete: `{ "ids": ["...", "..."] }` */
export async function DELETE(req: NextRequest) {
  if (!featureFlags.aiContentWorkflowEnabled()) {
    return NextResponse.json({ error: "Workflow disabled" }, { status: 503 });
  }
  try {
    const body = await req.json();
    const ids = Array.isArray(body.ids) ? (body.ids as string[]) : [];
    const result = await deleteInitiatives(ids);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: 400 },
    );
  }
}
