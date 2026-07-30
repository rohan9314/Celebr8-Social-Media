import { NextRequest, NextResponse } from "next/server";
import { verifySlackSignature } from "@/lib/slack/initiativeIntake";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  try {
    verifySlackSignature({
      signature: req.headers.get("x-slack-signature"),
      timestamp: req.headers.get("x-slack-request-timestamp"),
      rawBody,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unauthorized" },
      { status: 401 },
    );
  }

  const body = JSON.parse(rawBody) as { type?: string; challenge?: string };
  if (body.type === "url_verification" && body.challenge) {
    return NextResponse.json({ challenge: body.challenge });
  }

  // Acknowledge immediately; extend with event handlers as needed.
  return NextResponse.json({ ok: true });
}
