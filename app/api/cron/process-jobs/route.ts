import { NextRequest, NextResponse } from "next/server";
import { runWorkerOnce } from "@/lib/jobs/worker";
import { syncZohoReviewDecisions } from "@/lib/zoho/client";
import { featureFlags } from "@/lib/config/featureFlags";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Vercel Cron (or manual) drain for the shared job queue.
 * Auth: Authorization: Bearer $CRON_SECRET
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  } else if (process.env.VERCEL === "1") {
    return NextResponse.json(
      { error: "Set CRON_SECRET to enable job draining on Vercel" },
      { status: 503 },
    );
  }

  const max = Math.min(
    20,
    Number(req.nextUrl.searchParams.get("max") ?? "8") || 8,
  );
  let processed = 0;
  for (let i = 0; i < max; i++) {
    const did = await runWorkerOnce();
    if (!did) break;
    processed += 1;
  }

  let zohoSync: { checked: number; applied: number } | undefined;
  if (featureFlags.zohoStatusSyncEnabled()) {
    zohoSync = await syncZohoReviewDecisions();
  }

  return NextResponse.json({ processed, zohoSync });
}
