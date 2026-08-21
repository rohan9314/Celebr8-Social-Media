import { after, NextRequest, NextResponse } from "next/server";
import {
  handleInitiativeModalSubmission,
  openSlackModal,
  verifySlackSignature,
  SLACK_MODAL_CALLBACK_ID,
} from "@/lib/slack/initiativeIntake";
import { featureFlags } from "@/lib/config/featureFlags";

export const runtime = "nodejs";
/**
 * Slack ACK must be fast; after() continues draining jobs within this budget,
 * then schedules hop continuations for the rest of the chain.
 */
export const maxDuration = 60;

/**
 * After Slack responds, drain the queue with a time budget and chain further
 * serverless hops if work remains. Does not block the Slack 3s ACK.
 */
function kickBackgroundJobs(): void {
  after(async () => {
    try {
      const { drainAndMaybeContinue } = await import("@/lib/jobs/drain");
      const result = await drainAndMaybeContinue({
          maxJobs: Number(process.env.JOB_DRAIN_MAX_JOBS ?? "10") || 10,
          budgetMs: Number(process.env.JOB_DRAIN_BUDGET_MS ?? "45000") || 45000,
        hop: 0,
      });
      console.info(
        JSON.stringify({
          event: "slack_after_drain",
          processed: result.processed,
          hasMore: result.hasMore,
          continuationScheduled: result.continuationScheduled,
          stoppedReason: result.stoppedReason,
          elapsedMs: result.elapsedMs,
        }),
      );
    } catch (error) {
      console.error(
        "[slack] background job kick failed:",
        error instanceof Error ? error.message : error,
      );
    }
  });
}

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
  const payloadRaw = params.get("payload");
  if (!payloadRaw) {
    return NextResponse.json({ error: "Missing payload" }, { status: 400 });
  }

  let payload: {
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

  try {
    payload = JSON.parse(payloadRaw) as typeof payload;
  } catch {
    return NextResponse.json({ error: "Malformed payload" }, { status: 400 });
  }

  if (
    payload.type === "shortcut" &&
    payload.callback_id === "celebr8_create_initiative" &&
    payload.trigger_id
  ) {
    try {
      await openSlackModal(payload.trigger_id);
    } catch {
      // Acknowledge without exposing internals.
    }
    return new NextResponse("", { status: 200 });
  }

  if (
    payload.type === "view_submission" &&
    payload.view?.callback_id === SLACK_MODAL_CALLBACK_ID
  ) {
    try {
      await handleInitiativeModalSubmission({
        user: payload.user,
        team: payload.team,
        view: payload.view,
        channel: payload.channel,
      });
      // Enqueue already happened inside createInitiative; kick the worker
      // after responding so Slack's 3s budget is not spent on Hermes.
      kickBackgroundJobs();
      return NextResponse.json({ response_action: "clear" });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Submission failed";
      const safe =
        message.includes("not authorized") ||
        message.includes("required") ||
        message.includes("Unsupported") ||
        message.includes("positive number")
          ? message
          : "Could not create the initiative. Please check your inputs and try again.";
      return NextResponse.json({
        response_action: "errors",
        errors: {
          name: safe,
        },
      });
    }
  }

  return new NextResponse("", { status: 200 });
}
