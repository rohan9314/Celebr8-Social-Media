import { createHmac, timingSafeEqual } from "crypto";
import { featureFlags, getSlackStatusChannelId } from "@/lib/config/featureFlags";
import {
  assertSlackCreatorAllowed,
  findOrCreateUserFromSlack,
} from "@/lib/auth/roles";
import { createInitiative } from "@/lib/workflow/initiativeService";
import type { WorkflowPlatform } from "@/lib/workflow/platforms";
import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";

export function verifySlackSignature(input: {
  signature: string | null;
  timestamp: string | null;
  rawBody: string;
}): void {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret) {
    if (featureFlags.useMockSlack() || process.env.NODE_ENV !== "production") {
      return;
    }
    throw new Error("SLACK_SIGNING_SECRET is not configured");
  }
  if (!input.signature || !input.timestamp) {
    throw new Error("Missing Slack signature headers");
  }
  const ts = Number(input.timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 60 * 5) {
    throw new Error("Slack request timestamp outside replay window");
  }
  const base = `v0:${input.timestamp}:${input.rawBody}`;
  const digest = `v0=${createHmac("sha256", secret).update(base).digest("hex")}`;
  const a = Buffer.from(digest);
  const b = Buffer.from(input.signature);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("Invalid Slack signature");
  }
}

export function buildInitiativeModalView(triggerId?: string) {
  return {
    trigger_id: triggerId,
    view: {
      type: "modal",
      callback_id: "celebr8_initiative_modal",
      title: { type: "plain_text", text: "Celebr8 Initiative" },
      submit: { type: "plain_text", text: "Submit" },
      close: { type: "plain_text", text: "Cancel" },
      blocks: [
        {
          type: "input",
          block_id: "name",
          label: { type: "plain_text", text: "Initiative name" },
          element: { type: "plain_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "objective",
          label: { type: "plain_text", text: "Business objective" },
          element: { type: "plain_text_input", action_id: "value", multiline: true },
        },
        {
          type: "input",
          block_id: "audience",
          label: { type: "plain_text", text: "Target audience" },
          element: { type: "plain_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "primary_message",
          label: { type: "plain_text", text: "Primary message" },
          element: { type: "plain_text_input", action_id: "value", multiline: true },
        },
        {
          type: "input",
          block_id: "platforms",
          label: { type: "plain_text", text: "Platforms" },
          element: {
            type: "multi_static_select",
            action_id: "value",
            options: [
              "instagram",
              "facebook",
              "linkedin",
              "tiktok",
              "youtube_shorts",
              "x",
              "pinterest",
            ].map((p) => ({
              text: { type: "plain_text", text: p },
              value: p,
            })),
          },
        },
        {
          type: "input",
          block_id: "start_date",
          optional: true,
          label: { type: "plain_text", text: "Campaign start date (YYYY-MM-DD)" },
          element: { type: "plain_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "end_date",
          optional: true,
          label: { type: "plain_text", text: "Campaign end date (YYYY-MM-DD)" },
          element: { type: "plain_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "tone",
          label: { type: "plain_text", text: "Tone" },
          element: { type: "plain_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "cta",
          optional: true,
          label: { type: "plain_text", text: "Call to action" },
          element: { type: "plain_text_input", action_id: "value" },
        },
        {
          type: "input",
          block_id: "slideshow_count",
          label: { type: "plain_text", text: "Slideshow videos" },
          element: { type: "plain_text_input", action_id: "value", initial_value: "1" },
        },
        {
          type: "input",
          block_id: "image_count",
          label: { type: "plain_text", text: "Image posts" },
          element: { type: "plain_text_input", action_id: "value", initial_value: "0" },
        },
        {
          type: "input",
          block_id: "carousel_count",
          label: { type: "plain_text", text: "Carousel posts" },
          element: { type: "plain_text_input", action_id: "value", initial_value: "0" },
        },
        {
          type: "input",
          block_id: "text_count",
          label: { type: "plain_text", text: "Text posts" },
          element: { type: "plain_text_input", action_id: "value", initial_value: "0" },
        },
        {
          type: "input",
          block_id: "source_materials",
          optional: true,
          label: { type: "plain_text", text: "Source material / links" },
          element: { type: "plain_text_input", action_id: "value", multiline: true },
        },
        {
          type: "input",
          block_id: "special_instructions",
          optional: true,
          label: { type: "plain_text", text: "Special instructions" },
          element: { type: "plain_text_input", action_id: "value", multiline: true },
        },
        {
          type: "input",
          block_id: "strategy_approval",
          label: { type: "plain_text", text: "Require strategy approval before media?" },
          element: {
            type: "static_select",
            action_id: "value",
            options: [
              {
                text: { type: "plain_text", text: "Yes" },
                value: "yes",
              },
              {
                text: { type: "plain_text", text: "No" },
                value: "no",
              },
            ],
            initial_option: {
              text: { type: "plain_text", text: "Yes" },
              value: "yes",
            },
          },
        },
      ],
    },
  };
}

function fieldText(values: Record<string, unknown>, blockId: string): string {
  const block = values[blockId] as { value?: { value?: string } } | undefined;
  return block?.value?.value?.trim() ?? "";
}

export async function handleInitiativeModalSubmission(payload: {
  user: { id: string; name?: string; username?: string };
  team?: { id?: string };
  view: { state: { values: Record<string, unknown> }; id?: string };
  channel?: { id?: string };
}): Promise<{ initiativeId: string }> {
  assertSlackCreatorAllowed(payload.user.id);
  const user = await findOrCreateUserFromSlack({
    slackUserId: payload.user.id,
    displayName: payload.user.name ?? payload.user.username,
  });

  const values = payload.view.state.values;
  const platformsBlock = values.platforms as {
    value?: { selected_options?: Array<{ value: string }> };
  };
  const platforms = (platformsBlock?.value?.selected_options ?? []).map(
    (o) => o.value as WorkflowPlatform,
  );

  const strategyApproval =
    (
      values.strategy_approval as {
        value?: { selected_option?: { value?: string } };
      }
    )?.value?.selected_option?.value !== "no";

  const initiative = await createInitiative({
    name: fieldText(values, "name"),
    objective: fieldText(values, "objective"),
    targetAudience: fieldText(values, "audience")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    primaryMessage: fieldText(values, "primary_message"),
    platforms,
    campaignStartDate: fieldText(values, "start_date")
      ? new Date(fieldText(values, "start_date"))
      : null,
    campaignEndDate: fieldText(values, "end_date")
      ? new Date(fieldText(values, "end_date"))
      : null,
    tones: fieldText(values, "tone")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    callToAction: fieldText(values, "cta") || undefined,
    requestedDeliverables: {
      slideshowVideos: Number(fieldText(values, "slideshow_count") || "0"),
      imagePosts: Number(fieldText(values, "image_count") || "0"),
      carouselPosts: Number(fieldText(values, "carousel_count") || "0"),
      textPosts: Number(fieldText(values, "text_count") || "0"),
    },
    sourceMaterials: fieldText(values, "source_materials")
      ? [{ notes: fieldText(values, "source_materials") }]
      : [],
    specialInstructions: fieldText(values, "special_instructions")
      ? [fieldText(values, "special_instructions")]
      : [],
    strategyApprovalRequired: strategyApproval,
    createdFrom: "slack",
    createdByUserId: user.id,
    slackWorkspaceId: payload.team?.id,
    slackChannelId: payload.channel?.id ?? getSlackStatusChannelId(),
    slackUserId: payload.user.id,
    idempotencyKey: `slack-modal:${payload.user.id}:${payload.view.id ?? fieldText(values, "name")}`,
  });

  await postSlackMessage({
    channel: getSlackStatusChannelId() ?? payload.channel?.id,
    text: `Initiative created: *${initiative.name}* (\`${initiative.id}\`) — status \`${initiative.status}\``,
  });

  return { initiativeId: initiative.id };
}

export async function postSlackMessage(input: {
  channel?: string;
  text: string;
  threadTs?: string;
}): Promise<{ ts?: string } | null> {
  if (!input.channel) return null;
  if (featureFlags.useMockSlack() || !process.env.SLACK_BOT_TOKEN) {
    await writeAuditEvent({
      eventType: "slack.message_mock",
      source: "slack",
      metadata: input,
    });
    return { ts: `mock-${Date.now()}` };
  }

  const res = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      channel: input.channel,
      text: input.text,
      thread_ts: input.threadTs,
    }),
  });
  const json = (await res.json()) as { ok?: boolean; ts?: string; error?: string };
  if (!json.ok) {
    throw new Error(`Slack post failed: ${json.error ?? res.status}`);
  }
  return { ts: json.ts };
}

export async function openSlackModal(triggerId: string): Promise<void> {
  const body = buildInitiativeModalView(triggerId);
  if (featureFlags.useMockSlack() || !process.env.SLACK_BOT_TOKEN) {
    await writeAuditEvent({
      eventType: "slack.modal_mock_open",
      source: "slack",
      metadata: { triggerId },
    });
    return;
  }
  const res = await fetch("https://slack.com/api/views.open", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok?: boolean; error?: string };
  if (!json.ok) throw new Error(`Slack views.open failed: ${json.error}`);
}

export async function sendLifecycleSlackNotification(payload: {
  kind: string;
  initiativeId: string;
  contentBriefId?: string;
  reviewPackageId?: string;
  decision?: string;
}): Promise<void> {
  const initiative = await prisma.initiative.findUnique({
    where: { id: payload.initiativeId },
  });
  if (!initiative) return;

  const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
  let text = `Celebr8 update for *${initiative.name}*`;

  if (payload.kind === "strategy_ready") {
    text = `Strategy ready for *${initiative.name}*. Review: ${base}/initiatives/${initiative.id}`;
  } else if (payload.kind === "zoho_review_ready") {
    const pkg = payload.reviewPackageId
      ? await prisma.zohoReviewPackage.findUnique({
          where: { id: payload.reviewPackageId },
        })
      : null;
    text = `Zoho review ready for *${initiative.name}* — ${pkg?.title ?? "content"}. Zoho: ${pkg?.zohoReviewUrl ?? "n/a"} · Internal: ${base}/initiatives/${initiative.id}/content/${payload.contentBriefId}`;
  } else if (payload.kind === "approval_update") {
    text = `Content ${payload.decision} for *${initiative.name}* (${payload.contentBriefId})`;
  } else if (payload.kind === "assets_ready") {
    text = `Assets ready for *${initiative.name}* content ${payload.contentBriefId}`;
  }

  const channel = getSlackStatusChannelId() ?? initiative.slackChannelId ?? undefined;
  const result = await postSlackMessage({
    channel,
    text,
    threadTs: initiative.slackThreadTs ?? undefined,
  });

  if (result?.ts && !initiative.slackThreadTs) {
    await prisma.initiative.update({
      where: { id: initiative.id },
      data: { slackThreadTs: result.ts, slackMessageTs: result.ts },
    });
  }
}
