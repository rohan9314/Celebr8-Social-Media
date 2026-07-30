import { NextRequest, NextResponse } from "next/server";
import { approveStrategy } from "@/lib/workflow/contentPipeline";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  const { initiativeId } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  await approveStrategy(initiativeId, body.actorUserId);
  return NextResponse.json({ ok: true });
}
