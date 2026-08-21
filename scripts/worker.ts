import { config as loadEnv } from "dotenv";
import path from "path";

// Prefer .env.local (Next.js convention), then .env
loadEnv({ path: path.resolve(process.cwd(), ".env.local") });
loadEnv({ path: path.resolve(process.cwd(), ".env") });

import { runWorkerLoop } from "../lib/jobs/worker";

async function main() {
  const maxJobs = process.argv.includes("--once")
    ? 1
    : process.env.WORKER_MAX_JOBS
      ? Number(process.env.WORKER_MAX_JOBS)
      : undefined;

  console.log("[celebr8-worker] starting", {
    once: Boolean(maxJobs),
    mocks: {
      hermes: process.env.USE_MOCK_HERMES,
      image: process.env.USE_MOCK_IMAGE_PROVIDER,
      zoho: process.env.USE_MOCK_ZOHO,
      slack: process.env.USE_MOCK_SLACK,
      renderer: process.env.USE_FIXTURE_RENDERER,
    },
    imageProvider: process.env.IMAGE_GENERATION_PROVIDER,
  });

  if (maxJobs) {
    await runWorkerLoop({ maxJobs, idleMs: 200 });
    console.log("[celebr8-worker] finished batch");
    process.exit(0);
  }

  await runWorkerLoop({ idleMs: 1000 });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
