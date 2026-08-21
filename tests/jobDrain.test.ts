import { beforeEach, describe, expect, it, vi } from "vitest";

const runWorkerOnce = vi.fn();
const jobCount = vi.fn();

vi.mock("@/lib/jobs/worker", () => ({
  runWorkerOnce: (...args: unknown[]) => runWorkerOnce(...args),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    job: {
      count: (...args: unknown[]) => jobCount(...args),
    },
  },
}));

describe("drainQueuedJobs", () => {
  beforeEach(() => {
    vi.resetModules();
    runWorkerOnce.mockReset();
    jobCount.mockReset();
    delete process.env.JOB_DRAIN_MAX_JOBS;
    delete process.env.JOB_DRAIN_BUDGET_MS;
  });

  it("stops when the queue is empty", async () => {
    runWorkerOnce
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    jobCount.mockResolvedValue(0);

    const { drainQueuedJobs } = await import("@/lib/jobs/drain");
    const result = await drainQueuedJobs({ maxJobs: 20, budgetMs: 30_000 });
    expect(result.processed).toBe(2);
    expect(result.hasMore).toBe(false);
    expect(result.stoppedReason).toBe("empty");
  });

  it("stops at maxJobs and reports hasMore", async () => {
    runWorkerOnce.mockResolvedValue(true);
    jobCount.mockResolvedValue(3);

    const { drainQueuedJobs } = await import("@/lib/jobs/drain");
    const result = await drainQueuedJobs({ maxJobs: 3, budgetMs: 30_000 });
    expect(result.processed).toBe(3);
    expect(result.hasMore).toBe(true);
    expect(result.stoppedReason).toBe("max_jobs");
    expect(runWorkerOnce).toHaveBeenCalledTimes(3);
  });

  it("stops when time budget is exhausted", async () => {
    runWorkerOnce.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 30));
      return true;
    });
    jobCount.mockResolvedValue(1);

    const { drainQueuedJobs } = await import("@/lib/jobs/drain");
    const result = await drainQueuedJobs({ maxJobs: 50, budgetMs: 80 });
    expect(result.processed).toBeGreaterThanOrEqual(1);
    expect(result.stoppedReason).toBe("budget");
    expect(result.hasMore).toBe(true);
  });

  it("does not schedule continuation past hop limit", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 200 }),
    );
    process.env.APP_BASE_URL = "https://celebr8-social-media.vercel.app";
    process.env.CRON_SECRET = "test-secret";
    process.env.JOB_DRAIN_MAX_HOPS = "2";

    const { scheduleJobDrainContinuation } = await import("@/lib/jobs/drain");
    await scheduleJobDrainContinuation(2);
    expect(fetchMock).not.toHaveBeenCalled();

    await scheduleJobDrainContinuation(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain("hop=2");
    expect(calledUrl).toContain("/api/cron/process-jobs");

    fetchMock.mockRestore();
  });
});
