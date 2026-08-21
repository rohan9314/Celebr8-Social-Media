import { createHmac, timingSafeEqual } from "crypto";
import {
  featureFlags,
  getSlackStatusChannelId,
} from "@/lib/config/featureFlags";
import {
  assertSlackCreatorAllowed,
  findOrCreateUserFromSlack,
} from "@/lib/auth/roles";
import {
  createInitiative,
  type CreateInitiativeInput,
} from "@/lib/workflow/initiativeService";
import {
  WORKFLOW_PLATFORMS,
  type RequestedDeliverables,
  type WorkflowPlatform,
} from "@/lib/workflow/platforms";
import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";

export const SLACK_INITIATIVE_COMMANDS = [
  "/new-initiative",
  "/celebr8-initiative",
] as const;

export const SLACK_MODAL_CALLBACK_ID = "celebr8_initiative_modal";

export type PreferredMedium =
  | "hermes_decide"
  | "still_image"
  | "carousel"
  | "slideshow_video"
  | "mixed";

export function verifySlackSignature(input: {
  signature: string | null;
  timestamp: string | null;
  rawBody: string;
}): void {
  const secret = process.env.SLACK_SIGNING_SECRET;
  const isDeployed =
    process.env.VERCEL === "1" ||
    process.env.NODE_ENV === "production";

  if (!secret) {
    // Never skip signature checks on a deployed app — even if USE_MOCK_SLACK=true.
    if (isDeployed) {
      throw new Error("SLACK_SIGNING_SECRET is not configured");
    }
    if (featureFlags.useMockSlack()) {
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

/** Sign a body the same way Slack does (for tests). */
export function signSlackBody(
  rawBody: string,
  timestamp: string,
  secret: string,
): string {
  const base = `v0:${timestamp}:${rawBody}`;
  return `v0=${createHmac("sha256", secret).update(base).digest("hex")}`;
}

export function buildInitiativeModalView(triggerId?: string) {
  return {
    trigger_id: triggerId,
    view: {
      type: "modal",
      callback_id: SLACK_MODAL_CALLBACK_ID,
      title: { type: "plain_text", text: "New Initiative" },
      submit: { type: "plain_text", text: "Create" },
      close: { type: "plain_text", text: "Cancel" },
      blocks: [
        {
          type: "input",
          block_id: "name",
          label: { type: "plain_text", text: "Initiative name" },
          element: {
            type: "plain_text_input",
            action_id: "value",
            placeholder: {
              type: "plain_text",
              text: "e.g. Mother's Day family memories",
            },
          },
        },
        {
          type: "input",
          block_id: "description",
          label: {
            type: "plain_text",
            text: "Description / objective (primary input)",
          },
          element: {
            type: "plain_text_input",
            action_id: "value",
            multiline: true,
            placeholder: {
              type: "plain_text",
              text: "What should this campaign achieve? Who is it for? Key message?",
            },
          },
        },
        {
          type: "input",
          block_id: "audience",
          optional: true,
          label: { type: "plain_text", text: "Target audience (optional)" },
          element: {
            type: "plain_text_input",
            action_id: "value",
            placeholder: {
              type: "plain_text",
              text: "e.g. Adult children of aging parents",
            },
          },
        },
        {
          type: "input",
          block_id: "platform",
          label: { type: "plain_text", text: "Platform" },
          element: {
            type: "static_select",
            action_id: "value",
            options: WORKFLOW_PLATFORMS.map((p) => ({
              text: { type: "plain_text", text: p.replaceAll("_", " ") },
              value: p,
            })),
            initial_option: {
              text: { type: "plain_text", text: "instagram" },
              value: "instagram",
            },
          },
        },
        {
          type: "input",
          block_id: "post_count",
          label: { type: "plain_text", text: "Desired number of posts" },
          element: {
            type: "plain_text_input",
            action_id: "value",
            initial_value: "3",
          },
        },
        {
          type: "input",
          block_id: "preferred_medium",
          label: { type: "plain_text", text: "Preferred medium" },
          element: {
            type: "static_select",
            action_id: "value",
            options: [
              {
                text: { type: "plain_text", text: "Let Hermes decide" },
                value: "hermes_decide",
              },
              {
                text: { type: "plain_text", text: "Still image" },
                value: "still_image",
              },
              {
                text: { type: "plain_text", text: "Carousel" },
                value: "carousel",
              },
              {
                text: { type: "plain_text", text: "Slideshow video" },
                value: "slideshow_video",
              },
              {
                text: { type: "plain_text", text: "Mixed" },
                value: "mixed",
              },
            ],
            initial_option: {
              text: { type: "plain_text", text: "Let Hermes decide" },
              value: "hermes_decide",
            },
          },
        },
        {
          type: "input",
          block_id: "tone",
          optional: true,
          label: { type: "plain_text", text: "Tone / style (optional)" },
          element: {
            type: "plain_text_input",
            action_id: "value",
            placeholder: {
              type: "plain_text",
              text: "e.g. warm, hopeful, documentary",
            },
          },
        },
        {
          type: "input",
          block_id: "additional_instructions",
          optional: true,
          label: {
            type: "plain_text",
            text: "Additional instructions (optional)",
          },
          element: {
            type: "plain_text_input",
            action_id: "value",
            multiline: true,
          },
        },
      ],
    },
  };
}

export function fieldPlainText(
  values: Record<string, unknown>,
  blockId: string,
): string {
  const block = values[blockId] as
    | { value?: { value?: string | null } }
    | undefined;
  return block?.value?.value?.trim() ?? "";
}

export function fieldStaticSelect(
  values: Record<string, unknown>,
  blockId: string,
): string {
  const block = values[blockId] as
    | { value?: { selected_option?: { value?: string } } }
    | undefined;
  return block?.value?.selected_option?.value?.trim() ?? "";
}

/**
 * Map preferred medium + post count into the existing requestedDeliverables
 * shape used by Hermes planning and prepareContentMedia routing.
 */
export function deliverablesFromPreferredMedium(
  medium: PreferredMedium | string,
  postCount: number,
): RequestedDeliverables {
  const n = Math.max(1, Math.min(20, Math.floor(postCount) || 1));

  switch (medium) {
    case "still_image":
      return {
        slideshowVideos: 0,
        imagePosts: n,
        carouselPosts: 0,
        textPosts: 0,
      };
    case "carousel":
      return {
        slideshowVideos: 0,
        imagePosts: 0,
        carouselPosts: n,
        textPosts: 0,
      };
    case "slideshow_video":
      return {
        slideshowVideos: n,
        imagePosts: 0,
        carouselPosts: 0,
        textPosts: 0,
      };
    case "mixed": {
      // Spread across stills / carousels / slideshows; never force all to video.
      const slideshowVideos = Math.max(1, Math.floor(n / 3));
      const carouselPosts = Math.max(0, Math.floor(n / 3));
      const imagePosts = Math.max(0, n - slideshowVideos - carouselPosts);
      return { slideshowVideos, imagePosts, carouselPosts, textPosts: 0 };
    }
    case "hermes_decide":
    default:
      // Let planning defaults apply, but keep total near the requested count.
      return {
        slideshowVideos: Math.max(1, Math.ceil(n / 2)),
        imagePosts: Math.max(0, Math.floor(n / 2)),
        carouselPosts: 0,
        textPosts: 0,
      };
  }
}

export function parsePreferredMedium(raw: string): PreferredMedium {
  if (
    raw === "still_image" ||
    raw === "carousel" ||
    raw === "slideshow_video" ||
    raw === "mixed" ||
    raw === "hermes_decide"
  ) {
    return raw;
  }
  return "hermes_decide";
}

/** Convert Slack modal state.values → CreateInitiativeInput (no side effects). */
export function slackModalValuesToCreateInput(
  values: Record<string, unknown>,
  meta: {
    slackUserId: string;
    createdByUserId: string;
    slackWorkspaceId?: string;
    slackChannelId?: string;
    viewId?: string;
  },
): CreateInitiativeInput {
  const name = fieldPlainText(values, "name");
  const description = fieldPlainText(values, "description");
  if (!name) throw new Error("Initiative name is required");
  if (!description) throw new Error("Description / objective is required");

  const audienceRaw = fieldPlainText(values, "audience");
  const targetAudience = audienceRaw
    ? audienceRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : ["General audience"];

  const platformRaw = fieldStaticSelect(values, "platform") || "instagram";
  if (!(WORKFLOW_PLATFORMS as readonly string[]).includes(platformRaw)) {
    throw new Error(`Unsupported platform: ${platformRaw}`);
  }
  const platforms = [platformRaw as WorkflowPlatform];

  const postCount = Number(fieldPlainText(values, "post_count") || "3");
  if (!Number.isFinite(postCount) || postCount < 1) {
    throw new Error("Desired number of posts must be a positive number");
  }

  const preferredMedium = parsePreferredMedium(
    fieldStaticSelect(values, "preferred_medium") || "hermes_decide",
  );
  const requestedDeliverables = deliverablesFromPreferredMedium(
    preferredMedium,
    postCount,
  );

  const tone = fieldPlainText(values, "tone");
  const extra = fieldPlainText(values, "additional_instructions");
  const specialInstructions = [
    `Preferred medium: ${preferredMedium}`,
    extra || undefined,
  ].filter(Boolean) as string[];

  return {
    name,
    objective: description,
    primaryMessage: description.slice(0, 500),
    targetAudience,
    platforms,
    tones: tone
      ? tone
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : ["warm"],
    requestedDeliverables,
    specialInstructions,
    strategyApprovalRequired: false,
    createdFrom: "slack",
    createdByUserId: meta.createdByUserId,
    slackWorkspaceId: meta.slackWorkspaceId,
    slackChannelId: meta.slackChannelId ?? getSlackStatusChannelId(),
    slackUserId: meta.slackUserId,
    idempotencyKey: `slack-modal:${meta.slackUserId}:${meta.viewId ?? name}`,
  };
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

  const input = slackModalValuesToCreateInput(payload.view.state.values, {
    slackUserId: payload.user.id,
    createdByUserId: user.id,
    slackWorkspaceId: payload.team?.id,
    slackChannelId: payload.channel?.id ?? getSlackStatusChannelId(),
    viewId: payload.view.id,
  });

  // Same shared service as the web UI /api/initiatives route.
  const initiative = await createInitiative(input);

  const channel =
    getSlackStatusChannelId() ?? payload.channel?.id ?? undefined;
  await postSlackMessage({
    channel,
    text: `Initiative created: *${initiative.name}*. Hermes has started generating the content.`,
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
      metadata: { channel: input.channel, text: input.text },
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
  const json = (await res.json()) as {
    ok?: boolean;
    ts?: string;
    error?: string;
  };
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
    text = `Content ${payload.decision} for *${initiative.name}*`;
  } else if (payload.kind === "assets_ready") {
    text = `Assets ready for *${initiative.name}* — preparing Zoho review.`;
  }

  const channel =
    getSlackStatusChannelId() ?? initiative.slackChannelId ?? undefined;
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
