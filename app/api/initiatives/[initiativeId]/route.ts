import { NextRequest, NextResponse } from "next/server";
import {
  deleteInitiative,
  getInitiativeDetail,
  transitionInitiative,
} from "@/lib/workflow/initiativeService";
import type { InitiativeStatus } from "@/lib/generated/prisma";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  const { initiativeId } = await ctx.params;
  const initiative = await getInitiativeDetail(initiativeId);
  if (!initiative) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ initiative });
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  const { initiativeId } = await ctx.params;
  try {
    const body = await req.json();
    if (body.status) {
      const initiative = await transitionInitiative(
        initiativeId,
        body.status as InitiativeStatus,
        "web",
        body.actorUserId,
      );
      return NextResponse.json({ initiative });
    }
    return NextResponse.json({ error: "No supported fields" }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: 400 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ initiativeId: string }> },
) {
  const { initiativeId } = await ctx.params;
  try {
    await deleteInitiative(initiativeId);
    return NextResponse.json({ ok: true, id: initiativeId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed";
    const status = message === "Initiative not found" ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
