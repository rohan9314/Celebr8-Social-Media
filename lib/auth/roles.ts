import { prisma } from "@/lib/db";
import type { AppRole } from "@/lib/generated/prisma";
import {
  getSlackApproverUserIds,
  getSlackInitiativeCreatorUserIds,
} from "@/lib/config/featureFlags";

export function parseRoles(rolesJson: string): AppRole[] {
  try {
    const parsed = JSON.parse(rolesJson) as unknown;
    return Array.isArray(parsed) ? (parsed as AppRole[]) : [];
  } catch {
    return [];
  }
}

export async function findOrCreateUserFromSlack(input: {
  slackUserId: string;
  displayName?: string;
}) {
  const existing = await prisma.user.findUnique({
    where: { slackUserId: input.slackUserId },
  });
  if (existing) return existing;

  const roles = new Set<AppRole>();
  if (getSlackInitiativeCreatorUserIds().includes(input.slackUserId)) {
    roles.add("initiative_creator");
  }
  if (getSlackApproverUserIds().includes(input.slackUserId)) {
    roles.add("approver");
    roles.add("reviewer");
  }

  return prisma.user.create({
    data: {
      slackUserId: input.slackUserId,
      displayName: input.displayName ?? `Slack ${input.slackUserId}`,
      roles: JSON.stringify([...roles]),
    },
  });
}

export function userHasRole(
  rolesJson: string,
  role: AppRole | AppRole[],
): boolean {
  const roles = parseRoles(rolesJson);
  if (roles.includes("administrator")) return true;
  const needed = Array.isArray(role) ? role : [role];
  return needed.some((r) => roles.includes(r));
}

export function assertSlackCreatorAllowed(slackUserId: string): void {
  const allowlist = getSlackInitiativeCreatorUserIds();
  if (allowlist.length === 0) {
    throw new Error(
      "No initiative creators configured. Set CELEBR8_SLACK_INITIATIVE_CREATOR_USER_IDS.",
    );
  }
  if (!allowlist.includes(slackUserId)) {
    throw new Error("You are not authorized to create Celebr8 initiatives.");
  }
}

export function assertSlackApproverAllowed(slackUserId: string): void {
  const allowlist = getSlackApproverUserIds();
  if (allowlist.length === 0) {
    throw new Error(
      "No approvers configured. Set CELEBR8_SLACK_APPROVER_USER_IDS.",
    );
  }
  if (!allowlist.includes(slackUserId)) {
    throw new Error("You are not authorized to approve Celebr8 content.");
  }
}
