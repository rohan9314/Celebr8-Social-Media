import {
  claimNextJob,
  completeJob,
  failJob,
  type JobType,
} from "@/lib/jobs/queue";
import {
  approveStrategy,
  runContentPipeline,
  runGenerateCampaignStrategy,
  runGenerateContentBriefs,
} from "@/lib/workflow/contentPipeline";
import { submitContentToZoho, syncZohoReviewDecisions } from "@/lib/zoho/client";
import { sendLifecycleSlackNotification } from "@/lib/slack/initiativeIntake";
import { processRevision } from "@/lib/workflow/revisionService";
import { scheduleApprovedContent } from "@/lib/workflow/publishing";
import { featureFlags } from "@/lib/config/featureFlags";
import { markContentGenerationFailed } from "@/lib/workflow/markContentFailed";
import { prisma } from "@/lib/db";

export async function processJobByIdPayload(
  type: JobType,
  payload: Record<string, unknown>,
): Promise<void> {
  switch (type) {
    case "GENERATE_CAMPAIGN_STRATEGY":
      await runGenerateCampaignStrategy(String(payload.initiativeId));
      break;
    case "GENERATE_CONTENT_BRIEFS":
      await runGenerateContentBriefs(String(payload.initiativeId));
      break;
    case "GENERATE_CONTENT_PIPELINE":
      await runContentPipeline(String(payload.contentBriefId));
      break;
    case "SUBMIT_TO_ZOHO":
      await submitContentToZoho(String(payload.contentBriefId));
      break;
    case "SEND_SLACK_NOTIFICATION":
      await sendLifecycleSlackNotification(
        payload as {
          kind: string;
          initiativeId: string;
          contentBriefId?: string;
          reviewPackageId?: string;
          decision?: string;
        },
      );
      break;
    case "PROCESS_REVISION":
      await processRevision(String(payload.revisionRequestId));
      break;
    case "SCHEDULE_APPROVED_CONTENT":
      await scheduleApprovedContent({
        contentBriefId: String(payload.contentBriefId),
        contentVersionId: String(payload.contentVersionId),
        scheduledAt: payload.scheduledAt
          ? new Date(String(payload.scheduledAt))
          : undefined,
      });
      break;
    case "SYNC_ZOHO_STATUS":
      if (!featureFlags.zohoStatusSyncEnabled()) return;
      await syncZohoReviewDecisions();
      break;
    case "GENERATE_SLIDE_IMAGE":
    case "COMPOSE_SLIDE":
    case "RENDER_SLIDESHOW":
      // Handled inside GENERATE_CONTENT_PIPELINE for cohesion.
      break;
    default:
      throw new Error(`Unhandled job type: ${type}`);
  }
}

export async function runWorkerOnce(): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) return false;
  try {
    const payload = JSON.parse(job.payloadJson) as Record<string, unknown>;
    await processJobByIdPayload(job.type as JobType, payload);
    await completeJob(job.id, { ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();
    const retryable = !(
      lower.includes("no credits") ||
      lower.includes("billing") ||
      lower.includes("insufficient") ||
      lower.includes("not configured") ||
      lower.includes("content_medium_not_video") ||
      lower.includes("ffmpeg unavailable")
    );
    await failJob(job.id, message, retryable);

    // When retries are exhausted, surface failure on the content brief/slides
    // so the UI stops spinning forever.
    if (job.type === "GENERATE_CONTENT_PIPELINE") {
      const refreshed = await prisma.job.findUnique({ where: { id: job.id } });
      const payload = JSON.parse(job.payloadJson) as {
        contentBriefId?: string;
      };
      if (
        refreshed?.status === "failed" &&
        typeof payload.contentBriefId === "string"
      ) {
        await markContentGenerationFailed({
          contentBriefId: payload.contentBriefId,
          errorMessage: message,
        }).catch(() => undefined);
      }
    }
  }
  return true;
}

export async function runWorkerLoop(opts?: {
  idleMs?: number;
  maxJobs?: number;
}): Promise<void> {
  const idleMs = opts?.idleMs ?? 1000;
  let processed = 0;
  for (;;) {
    const did = await runWorkerOnce();
    if (did) {
      processed += 1;
      if (opts?.maxJobs && processed >= opts.maxJobs) return;
      continue;
    }
    if (opts?.maxJobs) return;
    await new Promise((r) => setTimeout(r, idleMs));
  }
}

// Re-export for API handlers that approve strategy inline
export { approveStrategy };
