import { NextResponse } from "next/server";
import { enqueueJob } from "@/lib/jobs/queue";

export async function POST() {
  const job = await enqueueJob({
    type: "SYNC_ZOHO_STATUS",
    payload: {},
    idempotencyKey: `zoho-sync:${Date.now()}`,
  });
  return NextResponse.json({ job });
}
