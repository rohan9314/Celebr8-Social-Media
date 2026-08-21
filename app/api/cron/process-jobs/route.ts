import { NextRequest, NextResponse } from "next/server";
import { drainAndMaybeContinue } from "@/lib/jobs/drain";
import { syncZohoReviewDecisions } from "@/lib/zoho/client";
import { featureFlags } from "@/lib/config/featureFlags";

export const runtime = "nodejs";
/** Hobby allows up to 60s; used for drain hops + daily recovery. */
export const maxDuration = 60;

/**
 * Shared job drain endpoint.
 * - Called from Slack after() continuations (hop chain)
 * - Called once daily by Vercel Hobby cron as a stranded-job recovery sweep
 *
 * Auth: Authorization: Bearer $CRON_SECRET (required on Vercel)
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
    40,
    Number(req.nextUrl.searchParams.get("max") ?? "12") || 12,
  );
  const hop = Math.max(0, Number(req.nextUrl.searchParams.get("hop") ?? "0") || 0);
  const recovery = req.nextUrl.searchParams.get("recovery") === "1";

  // Leave headroom under maxDuration for Zoho sync on recovery sweeps.
  const budgetMs = recovery ? 40_000 : 48_000;

  const drain = await drainAndMaybeContinue({
    maxJobs: max,
    budgetMs,
    hop,
  });

  let zohoSync: { checked: number; applied: number } | undefined;
  if (recovery && featureFlags.zohoStatusSyncEnabled()) {
    zohoSync = await syncZohoReviewDecisions();
  }

  return NextResponse.json({
    ...drain,
    hop,
    recovery,
    zohoSync,
  });
}
