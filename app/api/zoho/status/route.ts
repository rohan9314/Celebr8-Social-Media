import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { discoverZohoCapabilities, resolveReviewMode } from "@/lib/zoho/client";

export async function GET() {
  const connection = await prisma.zohoConnection.findFirst({
    where: { organizationId: "default" },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({
    status: connection?.status ?? "disconnected",
    reviewMode: connection?.reviewMode ?? resolveReviewMode(),
    capabilities: discoverZohoCapabilities(),
    portalId: connection?.portalId,
    brandId: connection?.brandId,
    // never return tokens
  });
}

export async function POST() {
  await prisma.zohoConnection.updateMany({
    where: { organizationId: "default" },
    data: { status: "disconnected", encryptedRefreshToken: "" },
  });
  return NextResponse.json({ ok: true });
}
