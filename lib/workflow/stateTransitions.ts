import type { ContentStatus, InitiativeStatus } from "@/lib/generated/prisma";

const INITIATIVE_TRANSITIONS: Record<InitiativeStatus, InitiativeStatus[]> = {
  draft: ["submitted", "cancelled"],
  submitted: ["planning", "cancelled", "failed"],
  planning: ["strategy_review", "generating_content", "failed", "paused", "cancelled"],
  strategy_review: ["generating_content", "paused", "cancelled", "failed"],
  generating_content: ["content_review", "failed", "paused", "cancelled"],
  content_review: ["active", "generating_content", "paused", "cancelled", "failed"],
  active: ["completed", "paused", "cancelled"],
  completed: [],
  paused: [
    "draft",
    "submitted",
    "planning",
    "strategy_review",
    "generating_content",
    "content_review",
    "active",
    "cancelled",
  ],
  cancelled: [],
  failed: ["submitted", "planning", "cancelled"],
};

const CONTENT_TRANSITIONS: Record<ContentStatus, ContentStatus[]> = {
  brief_created: [
    "awaiting_strategy_approval",
    "queued",
    "ready_for_zoho",
    "failed",
    "archived",
  ],
  awaiting_strategy_approval: ["queued", "archived", "failed"],
  queued: ["generating_images", "failed", "archived"],
  generating_images: ["composing_slides", "failed"],
  composing_slides: ["rendering", "ready_for_zoho", "failed"],
  rendering: ["ready_for_zoho", "failed"],
  ready_for_zoho: ["submitting_to_zoho", "failed", "archived"],
  submitting_to_zoho: ["awaiting_review", "failed"],
  awaiting_review: ["in_review", "approved", "approved_with_edits", "changes_requested", "rejected", "failed"],
  in_review: ["approved", "approved_with_edits", "changes_requested", "rejected", "failed"],
  changes_requested: ["regenerating", "archived", "failed"],
  regenerating: ["resubmitted", "ready_for_zoho", "failed"],
  resubmitted: ["awaiting_review", "ready_for_zoho", "failed"],
  approved: ["scheduled", "archived"],
  approved_with_edits: ["scheduled", "archived"],
  rejected: ["archived", "regenerating"],
  scheduled: ["published", "failed", "archived"],
  published: ["archived"],
  archived: [],
  failed: ["queued", "regenerating", "ready_for_zoho", "archived"],
};

export class InvalidStateTransitionError extends Error {
  constructor(
    public readonly entity: string,
    public readonly from: string,
    public readonly to: string,
  ) {
    super(`Invalid ${entity} transition: ${from} -> ${to}`);
    this.name = "InvalidStateTransitionError";
  }
}

export function assertInitiativeTransition(
  from: InitiativeStatus,
  to: InitiativeStatus,
): void {
  if (from === to) return;
  const allowed = INITIATIVE_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new InvalidStateTransitionError("initiative", from, to);
  }
}

export function assertContentTransition(
  from: ContentStatus,
  to: ContentStatus,
): void {
  if (from === to) return;
  const allowed = CONTENT_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new InvalidStateTransitionError("content", from, to);
  }
}

export function canInitiativeTransition(
  from: InitiativeStatus,
  to: InitiativeStatus,
): boolean {
  try {
    assertInitiativeTransition(from, to);
    return true;
  } catch {
    return false;
  }
}
