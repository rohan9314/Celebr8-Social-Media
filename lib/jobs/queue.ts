import { prisma } from "@/lib/db";
import type { Job, JobStatus } from "@/lib/generated/prisma";

export type JobType =
  | "GENERATE_CAMPAIGN_STRATEGY"
  | "GENERATE_CONTENT_BRIEFS"
  | "GENERATE_SLIDE_IMAGE"
  | "COMPOSE_SLIDE"
  | "RENDER_SLIDESHOW"
  | "SUBMIT_TO_ZOHO"
  | "SYNC_ZOHO_STATUS"
  | "PROCESS_REVISION"
  | "SEND_SLACK_NOTIFICATION"
  | "SCHEDULE_APPROVED_CONTENT"
  | "GENERATE_CONTENT_PIPELINE";

export async function enqueueJob(input: {
  type: JobType;
  initiativeId?: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  maxAttempts?: number;
  delayMs?: number;
}): Promise<Job> {
  if (input.idempotencyKey) {
    const existing = await prisma.job.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (existing.status === "failed" || existing.status === "cancelled") {
        return prisma.job.update({
          where: { id: existing.id },
          data: {
            status: "pending",
            attempts: 0,
            errorMessage: null,
            resultJson: null,
            startedAt: null,
            completedAt: null,
            progress: 0,
            nextRunAt: new Date(Date.now() + (input.delayMs ?? 0)),
            payloadJson: JSON.stringify(input.payload),
            maxAttempts: input.maxAttempts ?? existing.maxAttempts,
          },
        });
      }
      return existing;
    }
  }

  return prisma.job.create({
    data: {
      type: input.type,
      initiativeId: input.initiativeId,
      payloadJson: JSON.stringify(input.payload),
      idempotencyKey: input.idempotencyKey,
      maxAttempts: input.maxAttempts ?? 3,
      nextRunAt: new Date(Date.now() + (input.delayMs ?? 0)),
      status: "pending",
    },
  });
}

export async function claimNextJob(): Promise<Job | null> {
  // Recover workers that crashed mid-job (or hung past the LLM timeout window).
  const staleMs = Number(process.env.JOB_STALE_MS ?? String(3 * 60_000));
  const staleBefore = new Date(Date.now() - staleMs);
  await prisma.job.updateMany({
    where: { status: "running", startedAt: { lt: staleBefore } },
    data: {
      status: "pending",
      errorMessage: "Recovered stale running job",
      nextRunAt: new Date(),
    },
  });

  const next = await prisma.job.findFirst({
    where: {
      status: "pending",
      nextRunAt: { lte: new Date() },
    },
    orderBy: { createdAt: "asc" },
  });
  if (!next) return null;

  const updated = await prisma.job.updateMany({
    where: { id: next.id, status: "pending" },
    data: {
      status: "running",
      startedAt: new Date(),
      attempts: { increment: 1 },
    },
  });

  if (updated.count === 0) return null;
  return prisma.job.findUnique({ where: { id: next.id } });
}

export async function completeJob(
  jobId: string,
  result?: Record<string, unknown>,
): Promise<void> {
  await prisma.job.update({
    where: { id: jobId },
    data: {
      status: "completed",
      completedAt: new Date(),
      progress: 100,
      resultJson: result ? JSON.stringify(result) : null,
    },
  });
}

export async function failJob(
  jobId: string,
  errorMessage: string,
  retry = true,
): Promise<void> {
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  const canRetry = retry && job.attempts < job.maxAttempts;
  const backoffMs = Math.min(60_000, 1000 * 2 ** job.attempts) + Math.floor(Math.random() * 500);

  await prisma.job.update({
    where: { id: jobId },
    data: {
      status: (canRetry ? "pending" : "failed") as JobStatus,
      errorMessage,
      nextRunAt: canRetry ? new Date(Date.now() + backoffMs) : new Date(),
      completedAt: canRetry ? null : new Date(),
    },
  });
}

export async function setJobProgress(jobId: string, progress: number): Promise<void> {
  await prisma.job.update({
    where: { id: jobId },
    data: { progress: Math.max(0, Math.min(100, progress)) },
  });
}
