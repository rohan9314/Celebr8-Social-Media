import { prisma } from "@/lib/db";
import { featureFlags } from "@/lib/config/featureFlags";
import { assertContentVersionPublishable } from "@/lib/workflow/approvalGuard";
import { writeAuditEvent } from "@/lib/audit/auditLog";
import { transitionContent } from "@/lib/workflow/contentPipeline";

export async function scheduleApprovedContent(input: {
  contentBriefId: string;
  contentVersionId: string;
  scheduledAt?: Date;
  actorUserId?: string;
}) {
  if (!featureFlags.publishingEnabled()) {
    throw new Error(
      "PUBLISHING_ENABLED is false. Enable explicitly after approvals are verified.",
    );
  }

  const brief = await prisma.contentBrief.findUniqueOrThrow({
    where: { id: input.contentBriefId },
  });

  await assertContentVersionPublishable({
    contentBriefId: input.contentBriefId,
    contentVersionId: input.contentVersionId,
    platform: brief.platform,
  });

  const record = await prisma.publishingRecord.create({
    data: {
      initiativeId: brief.initiativeId,
      contentBriefId: brief.id,
      contentVersionId: input.contentVersionId,
      platform: brief.platform,
      scheduledAt: input.scheduledAt ?? new Date(),
      status: "scheduled",
    },
  });

  await transitionContent(brief.id, "scheduled");

  await writeAuditEvent({
    eventType: "content.scheduled",
    source: "web",
    initiativeId: brief.initiativeId,
    contentBriefId: brief.id,
    contentVersionId: input.contentVersionId,
    actorUserId: input.actorUserId,
    metadata: { publishingRecordId: record.id },
  });

  return record;
}
