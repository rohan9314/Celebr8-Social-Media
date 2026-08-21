import { prisma } from "@/lib/db";
import { writeAuditEvent } from "@/lib/audit/auditLog";

/**
 * Mark a content brief (and its in-progress slides) as failed so the UI
 * never spins forever after a job exhausts retries.
 */
export async function markContentGenerationFailed(input: {
  contentBriefId: string;
  errorMessage: string;
}): Promise<void> {
  const message = input.errorMessage.slice(0, 500);
  const brief = await prisma.contentBrief.findUnique({
    where: { id: input.contentBriefId },
    include: { slideshow: { include: { slides: true } } },
  });
  if (!brief) return;

  await prisma.contentBrief.update({
    where: { id: brief.id },
    data: {
      status: "failed",
      errorMessage: message,
    },
  });

  if (brief.slideshow?.slides?.length) {
    const stuck = brief.slideshow.slides.filter((s) =>
      ["pending", "queued", "generating", "generated", "composing"].includes(
        s.generationStatus,
      ),
    );
    if (stuck.length) {
      await prisma.slide.updateMany({
        where: { id: { in: stuck.map((s) => s.id) } },
        data: {
          generationStatus: "failed",
          errorMessage: message,
        },
      });
    }
  }

  await writeAuditEvent({
    eventType: "content.generation_failed",
    source: "worker",
    initiativeId: brief.initiativeId,
    contentBriefId: brief.id,
    metadata: { error: message },
  });

  console.error(
    JSON.stringify({
      event: "content_generation_failed",
      contentBriefId: brief.id,
      initiativeId: brief.initiativeId,
      error: message,
    }),
  );
}
