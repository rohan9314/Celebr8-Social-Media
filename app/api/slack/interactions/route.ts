import { NextRequest, NextResponse } from "next/server";
import {
  handleInitiativeModalSubmission,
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
  const payloadRaw = params.get("payload");
  if (!payloadRaw) {
    return NextResponse.json({ error: "Missing payload" }, { status: 400 });
  }

  const payload = JSON.parse(payloadRaw) as {
    type: string;
    trigger_id?: string;
    callback_id?: string;
    view?: {
      callback_id?: string;
      id?: string;
      state: { values: Record<string, unknown> };
    };
    user: { id: string; name?: string; username?: string };
    team?: { id?: string };
    channel?: { id?: string };
  };

  if (
    payload.type === "shortcut" &&
    payload.callback_id === "celebr8_create_initiative" &&
    payload.trigger_id
  ) {
    await openSlackModal(payload.trigger_id);
    return new NextResponse("", { status: 200 });
  }

  if (
    payload.type === "view_submission" &&
    payload.view?.callback_id === "celebr8_initiative_modal"
  ) {
    try {
      const result = await handleInitiativeModalSubmission({
        user: payload.user,
        team: payload.team,
        view: payload.view,
        channel: payload.channel,
      });
      return NextResponse.json({
        response_action: "clear",
        // Slack ignores unknown fields; confirmation goes via channel message.
        initiativeId: result.initiativeId,
      });
    } catch (error) {
      return NextResponse.json({
        response_action: "errors",
        errors: {
          name: error instanceof Error ? error.message : "Submission failed",
        },
      });
    }
  }

  return new NextResponse("", { status: 200 });
}
