import { NextRequest, NextResponse } from "next/server";
import { enqueueJob } from "@/lib/jobs/queue";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  const { initiativeId } = await ctx.params;
  const job = await enqueueJob({
    type: "GENERATE_CONTENT_BRIEFS",
    initiativeId,
    payload: { initiativeId },
    idempotencyKey: `briefs:${initiativeId}:manual`,
  });
  return NextResponse.json({ job });
}
