import { NextRequest, NextResponse } from "next/server";
import {
  openSlackModal,
  verifySlackSignature,
} from "@/lib/slack/initiativeIntake";
import { featureFlags } from "@/lib/config/featureFlags";

export async function POST(req: NextRequest) {
  if (!featureFlags.slackInitiativeIntakeEnabled()) {
    return NextResponse.json({ error: "Slack intake disabled" }, { status: 503 });
  }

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

  const params = new URLSearchParams(rawBody);
  const command = params.get("command");
  const triggerId = params.get("trigger_id");
  const userId = params.get("user_id");

  if (command === "/celebr8-initiative" && triggerId) {
    try {
      // Authorization checked on modal submit; creators validated there.
      void userId;
      await openSlackModal(triggerId);
      return new NextResponse("", { status: 200 });
    } catch (error) {
      return NextResponse.json({
        response_type: "ephemeral",
        text: error instanceof Error ? error.message : "Failed to open modal",
      });
    }
  }

  return NextResponse.json({
    response_type: "ephemeral",
    text: "Unknown command",
  });
}
