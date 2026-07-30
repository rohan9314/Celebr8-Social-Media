import { NextRequest, NextResponse } from "next/server";
import { handleZohoOAuthCallback } from "@/lib/zoho/client";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    return NextResponse.json({ error: "Missing code/state" }, { status: 400 });
  }
  try {
    await handleZohoOAuthCallback({ code, state });
    return NextResponse.redirect(
      new URL("/initiatives?zoho=connected", req.url),
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "OAuth failed" },
      { status: 400 },
    );
  }
}
