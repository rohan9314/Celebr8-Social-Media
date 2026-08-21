import { NextRequest, NextResponse } from "next/server";
import {
  openSlackModal,
  verifySlackSignature,
  SLACK_INITIATIVE_COMMANDS,
} from "@/lib/slack/initiativeIntake";
import { assertSlackCreatorAllowed } from "@/lib/auth/roles";
import { featureFlags } from "@/lib/config/featureFlags";

export const runtime = "nodejs";
/** Slack slash commands must respond within ~3s; views.open is the only network call. */
export const maxDuration = 10;

export async function POST(req: NextRequest) {
  if (!featureFlags.slackInitiativeIntakeEnabled()) {
    return NextResponse.json(
      { error: "Slack intake disabled" },
      { status: 503 },
    );
  }

  const rawBody = await req.text();
  try {
    verifySlackSignature({
      signature: req.headers.get("x-slack-signature"),
      timestamp: req.headers.get("x-slack-request-timestamp"),
      rawBody,
    });
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = new URLSearchParams(rawBody);
  const command = params.get("command") ?? "";
  const triggerId = params.get("trigger_id");
  const userId = params.get("user_id") ?? "";

  if (
    (SLACK_INITIATIVE_COMMANDS as readonly string[]).includes(command) &&
    triggerId
  ) {
    try {
      assertSlackCreatorAllowed(userId);
      await openSlackModal(triggerId);
      return new NextResponse("", { status: 200 });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to open modal";
      return NextResponse.json({
        response_type: "ephemeral",
        text: message.includes("not authorized")
          ? "You are not authorized to create Celebr8 initiatives."
          : "Could not open the New Initiative form. Please try again.",
      });
    }
  }

  return NextResponse.json({
    response_type: "ephemeral",
    text: "Unknown command. Use /new-initiative to create a campaign.",
  });
}
