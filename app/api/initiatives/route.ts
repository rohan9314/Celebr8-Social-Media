import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  createInitiative,
  deleteInitiatives,
} from "@/lib/workflow/initiativeService";
import { featureFlags } from "@/lib/config/featureFlags";
import type { WorkflowPlatform } from "@/lib/workflow/platforms";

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

    // Start generating immediately so the UI never waits on a manual job button.
    const { runWorkerOnce } = await import("@/lib/jobs/worker");
    let processed = 0;
    for (let i = 0; i < 8; i++) {
      const did = await runWorkerOnce();
      if (!did) break;
      processed += 1;
    }

    return NextResponse.json({ initiative, processed }, { status: 201 });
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
