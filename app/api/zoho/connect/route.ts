import { NextRequest, NextResponse } from "next/server";
import { createZohoAuthUrl } from "@/lib/zoho/client";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const authUrl = await createZohoAuthUrl(
    url.searchParams.get("userId") ?? undefined,
  );
  return NextResponse.redirect(authUrl);
}
