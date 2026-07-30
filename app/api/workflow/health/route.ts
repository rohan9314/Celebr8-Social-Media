import { NextResponse } from "next/server";
import { runWorkerOnce } from "@/lib/jobs/worker";
import { featureFlags } from "@/lib/config/featureFlags";
import { discoverZohoCapabilities } from "@/lib/zoho/client";
import { checkHermesHealth } from "@/lib/llm/hermesHealth";
import { getImageGenerationProvider } from "@/lib/media/imageProviders";

export async function GET() {
  const hermes = await checkHermesHealth();
  const image = getImageGenerationProvider();
  return NextResponse.json({
    workflowEnabled: featureFlags.aiContentWorkflowEnabled(),
    requireHumanApproval: featureFlags.requireHumanApproval(),
    publishingEnabled: featureFlags.publishingEnabled(),
    hermes: {
      configured: hermes.configured,
      reachable: hermes.reachable,
    },
    imageProvider: image.name,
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

export async function POST() {
  // Dev helper to drain one job from HTTP (prefer `npm run worker`)
  const did = await runWorkerOnce();
  return NextResponse.json({ processed: did });
}
