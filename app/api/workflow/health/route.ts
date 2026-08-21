import { NextResponse } from "next/server";
import { runWorkerOnce } from "@/lib/jobs/worker";
import { featureFlags } from "@/lib/config/featureFlags";
import { discoverZohoCapabilities } from "@/lib/zoho/client";
import { checkHermesHealth } from "@/lib/llm/hermesHealth";
import { resolveImageGenerationProvider } from "@/lib/media/imageProviders";
import { checkFfmpegAvailable } from "@/lib/media/slideshowRenderer";

export async function GET() {
  const hermes = await checkHermesHealth();
  const image = resolveImageGenerationProvider();
  const ffmpeg = await checkFfmpegAvailable();
  return NextResponse.json({
    workflowEnabled: featureFlags.aiContentWorkflowEnabled(),
    requireHumanApproval: featureFlags.requireHumanApproval(),
    publishingEnabled: featureFlags.publishingEnabled(),
    slideshowRenderingEnabled: featureFlags.slideshowRenderingEnabled(),
    aiVideoGenerationEnabled: featureFlags.aiVideoGenerationEnabled(),
    hermes: {
      configured: hermes.configured,
      reachable: hermes.reachable,
    },
    imageProvider: image.name,
    imageConfigured: image.configured,
    imageError: image.error ?? null,
    ffmpeg,
    zoho: discoverZohoCapabilities(),
    mocks: {
      hermes: featureFlags.useMockHermes(),
      image: featureFlags.useMockImageProvider(),
      zoho: featureFlags.useMockZoho(),
      slack: featureFlags.useMockSlack(),
      renderer: featureFlags.useFixtureRenderer(),
    },
  });
}

export async function POST(req: Request) {
  // Dev helper: process jobs from HTTP (prefer `npm run worker` for long runs).
  // Body `{ "drain": true, "max": 40 }` drains up to max jobs in one request.
  let drain = false;
  let max = 1;
  try {
    const body = (await req.json()) as { drain?: boolean; max?: number };
    drain = Boolean(body.drain);
    if (typeof body.max === "number" && body.max > 0) {
      max = Math.min(80, Math.floor(body.max));
    }
  } catch {
    // empty body → single job
  }

  if (!drain) {
    const did = await runWorkerOnce();
    return NextResponse.json({ processed: did ? 1 : 0 });
  }

  let processed = 0;
  for (let i = 0; i < max; i++) {
    const did = await runWorkerOnce();
    if (!did) break;
    processed += 1;
  }
  return NextResponse.json({ processed });
}
