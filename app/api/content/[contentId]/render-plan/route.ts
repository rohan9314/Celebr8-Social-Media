import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  const { contentId } = await ctx.params;
  const plans = await prisma.storedRenderPlan.findMany({
    where: { contentBriefId: contentId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return NextResponse.json({
    contentId,
    renderPlans: plans.map((p) => ({
      ...p,
      plan: JSON.parse(p.planJson) as unknown,
    })),
  });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ contentId: string }> },
) {
  const { contentId } = await ctx.params;
  const body = (await req.json()) as {
    planJson?: unknown;
    provider?: string;
  };
  if (!body.planJson) {
    return NextResponse.json({ error: "planJson required" }, { status: 400 });
  }
  const planJson = JSON.stringify(body.planJson);
  const { createHash } = await import("crypto");
  const planHash = createHash("sha256").update(planJson).digest("hex").slice(0, 24);
  const plan = await prisma.storedRenderPlan.create({
    data: {
      contentBriefId: contentId,
      provider: body.provider ?? "deterministic",
      planJson,
      planHash,
    },
  });
  return NextResponse.json({ renderPlan: plan });
}
