import { NextResponse } from "next/server";
import { DeepSeekAdapter } from "@/lib/llm/deepseekAdapter";
import { checkHermesHealth } from "@/lib/llm/hermesHealth";
import { getConfiguredProviderType } from "@/lib/llm/providerFactory";

export async function GET() {
  const hermes = await checkHermesHealth();
  const deepseek = new DeepSeekAdapter();
  const activeProvider = getConfiguredProviderType();

  return NextResponse.json({
    activeProvider,
    hermes: {
      ...hermes,
      setupHint: hermes.reachable
        ? "Hermes gateway is running. Campaigns will be orchestrated via Hermes (DeepSeek backend configured in hermes setup)."
        : "Install Hermes, run `hermes setup` with DeepSeek, enable API server, then `hermes gateway`.",
    },
    deepseek: {
      configured: deepseek.isConfigured(),
      role: "Direct fallback when Hermes gateway is unavailable",
    },
  });
}
