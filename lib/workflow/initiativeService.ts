import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import {
  assertInitiativeTransition,
} from "@/lib/workflow/stateTransitions";
import {
  DEFAULT_DELIVERABLES,
  WORKFLOW_PLATFORMS,
  type RequestedDeliverables,
  type WorkflowPlatform,
} from "@/lib/workflow/platforms";
import type { Initiative, InitiativeStatus } from "@/lib/generated/prisma";
import { enqueueJob } from "@/lib/jobs/queue";

export interface CreateInitiativeInput {
  name: string;
  objective: string;
  targetAudience: string[];
  primaryMessage: string;
  platforms: WorkflowPlatform[];
  campaignStartDate?: Date | null;
  campaignEndDate?: Date | null;
  tones: string[];
  callToAction?: string;
  requestedDeliverables?: Partial<RequestedDeliverables>;
  sourceMaterials?: Array<{ type?: string; url?: string; notes?: string }>;
  specialInstructions?: string[];
  strategyApprovalRequired?: boolean;
  createdFrom: "slack" | "web" | "api";
  createdByUserId?: string;
  slackWorkspaceId?: string;
  slackChannelId?: string;
  slackUserId?: string;
  slackMessageTs?: string;
  idempotencyKey?: string;
}

function validateCreateInput(input: CreateInitiativeInput): void {
  if (!input.name?.trim()) throw new Error("Initiative name is required");
  if (!input.objective?.trim()) throw new Error("Objective is required");
  if (!input.primaryMessage?.trim())
    throw new Error("Primary message is required");
  if (!input.targetAudience?.length)
    throw new Error("At least one target audience is required");
  if (!input.platforms?.length) throw new Error("Select at least one platform");
  for (const p of input.platforms) {
    if (!(WORKFLOW_PLATFORMS as readonly string[]).includes(p)) {
      throw new Error(`Unsupported platform: ${p}`);
    }
  }
}

export async function createInitiative(
  input: CreateInitiativeInput,
): Promise<Initiative> {
  validateCreateInput(input);

  if (input.idempotencyKey) {
    const existing = await prisma.initiative.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;
  }

  const deliverables = {
    ...DEFAULT_DELIVERABLES,
    ...input.requestedDeliverables,
  };

  const initiative = await prisma.initiative.create({
    data: {
      name: input.name.trim(),
      status: "submitted",
      objective: input.objective.trim(),
      targetAudienceJson: JSON.stringify(input.targetAudience),
      primaryMessage: input.primaryMessage.trim(),
      platformsJson: JSON.stringify(input.platforms),
      campaignStartDate: input.campaignStartDate ?? null,
      campaignEndDate: input.campaignEndDate ?? null,
      tonesJson: JSON.stringify(input.tones ?? []),
      callToAction: input.callToAction ?? null,
      requestedDeliverablesJson: JSON.stringify(deliverables),
      sourceMaterialsJson: JSON.stringify(input.sourceMaterials ?? []),
      specialInstructionsJson: JSON.stringify(input.specialInstructions ?? []),
      strategyApprovalRequired: input.strategyApprovalRequired ?? true,
      createdFrom: input.createdFrom,
      createdByUserId: input.createdByUserId,
      slackWorkspaceId: input.slackWorkspaceId,
      slackChannelId: input.slackChannelId,
      slackUserId: input.slackUserId,
      slackMessageTs: input.slackMessageTs,
      idempotencyKey: input.idempotencyKey,
    },
  });

  await writeAuditEvent({
    eventType: "initiative.created",
    source: input.createdFrom === "slack" ? "slack" : "web",
    initiativeId: initiative.id,
    actorUserId: input.createdByUserId,
    actorExternalId: input.slackUserId,
    metadata: {
      name: initiative.name,
      platforms: input.platforms,
      deliverables,
    },
  });

  await transitionInitiative(initiative.id, "planning", "system");

  await enqueueJob({
    type: "GENERATE_CAMPAIGN_STRATEGY",
    initiativeId: initiative.id,
    payload: { initiativeId: initiative.id },
    idempotencyKey: `strategy:${initiative.id}`,
  });

  return prisma.initiative.findUniqueOrThrow({ where: { id: initiative.id } });
}

export async function transitionInitiative(
  initiativeId: string,
  to: InitiativeStatus,
  source: "system" | "slack" | "zoho" | "web" | "worker",
  actorUserId?: string,
): Promise<Initiative> {
  const current = await prisma.initiative.findUniqueOrThrow({
    where: { id: initiativeId },
  });
  assertInitiativeTransition(current.status, to);
  const updated = await prisma.initiative.update({
    where: { id: initiativeId },
    data: { status: to },
  });
  await writeAuditEvent({
    eventType: "initiative.status_changed",
    source,
    initiativeId,
    actorUserId,
    metadata: { from: current.status, to },
  });
  return updated;
}

export async function getInitiativeDetail(initiativeId: string) {
  return prisma.initiative.findUnique({
    where: { id: initiativeId },
    include: {
      strategy: true,
      contentBriefs: {
        include: {
          slideshow: { include: { slides: { orderBy: { slideNumber: "asc" } } } },
          versions: { orderBy: { versionNumber: "desc" } },
          reviewPackages: { orderBy: { createdAt: "desc" } },
          approvalEvents: { orderBy: { createdAt: "desc" } },
        },
      },
      auditEvents: { orderBy: { createdAt: "desc" }, take: 100 },
      jobs: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
}
