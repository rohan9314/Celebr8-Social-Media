import { NextRequest, NextResponse } from "next/server";
import { enqueueJob } from "@/lib/jobs/queue";
import { approveStrategy } from "@/lib/workflow/contentPipeline";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  const { initiativeId } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const job = await enqueueJob({
    type: "GENERATE_CAMPAIGN_STRATEGY",
    initiativeId,
    payload: { initiativeId },
    idempotencyKey: body.force
      ? `strategy:${initiativeId}:${Date.now()}`
      : `strategy:${initiativeId}`,
  });
  return NextResponse.json({ job });
}

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  // Approve strategy via PUT for thin routing without extra folders when needed
  const { initiativeId } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  await approveStrategy(initiativeId, body.actorUserId);
  return NextResponse.json({ ok: true });
}
