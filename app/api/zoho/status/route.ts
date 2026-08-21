import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  discoverZohoCapabilities,
  resolveReviewMode,
} from "@/lib/zoho/client";
import {
  getZohoConnectionKey,
  getZohoCrmFieldMap,
  getZohoCrmModuleApiName,
  getZohoCrmStatusValues,
  getZohoProduct,
} from "@/lib/zoho/config";

export async function GET() {
  const connection = await prisma.zohoConnection.findFirst({
    where: { organizationId: getZohoConnectionKey() },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({
    status: connection?.status ?? "disconnected",
    connectionKey: getZohoConnectionKey(),
    product: getZohoProduct(),
    reviewMode: connection?.reviewMode ?? resolveReviewMode(),
    capabilities: discoverZohoCapabilities(),
    crm:
      getZohoProduct() === "crm"
        ? {
            moduleApiName: getZohoCrmModuleApiName(),
            fieldMap: getZohoCrmFieldMap(),
            statusValues: getZohoCrmStatusValues(),
          }
        : undefined,
    portalId: connection?.portalId,
    brandId: connection?.brandId,
    // never return tokens
  });
}

export async function POST() {
  await prisma.zohoConnection.updateMany({
    where: { organizationId: getZohoConnectionKey() },
    data: { status: "disconnected", encryptedRefreshToken: "" },
  });
  return NextResponse.json({ ok: true });
}
