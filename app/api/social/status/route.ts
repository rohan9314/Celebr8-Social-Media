import { NextResponse } from "next/server";
import { DeepSeekAdapter } from "@/lib/llm/deepseekAdapter";
import { checkHermesHealth } from "@/lib/llm/hermesHealth";
import { NousPortalAdapter } from "@/lib/llm/nousPortalAdapter";
import {
  getConfiguredProviderType,
  getHermesWorkflowCompletionProvider,
} from "@/lib/llm/providerFactory";

export async function GET() {
  const hermes = await checkHermesHealth();
  const deepseek = new DeepSeekAdapter();
  const nous = new NousPortalAdapter();
  const activeProvider = getConfiguredProviderType();
  const completionProvider = getHermesWorkflowCompletionProvider();

  const completionLabel =
    completionProvider &&
    (hermes.reachable || nous.isConfigured())
      ? completionProvider.name === "nous-portal"
        ? "nous-portal (hermes-workflow)"
        : `${completionProvider.name} (hermes-workflow)`
      : nous.isConfigured()
        ? "nous-portal"
        : activeProvider;

  return NextResponse.json({
    activeProvider: completionLabel ?? activeProvider,
    hermes: {
      ...hermes,
      setupHint: hermes.reachable
        ? "Hermes gateway is running. Generation uses Nous Portal inference when NOUS_API_KEY is set."
        : "Optional for status — set NOUS_API_KEY in .env.local for generation without the gateway.",
    },
    nous: {
      configured: nous.isConfigured(),
      model: process.env.NOUS_MODEL ?? "deepseek/deepseek-v4-pro",
      role: "Primary completion API for structured JSON campaigns (Hermes workflow)",
    },
    deepseek: {
      configured: deepseek.isConfigured(),
      role: "Direct fallback when Nous Portal is unavailable",
    },
  });
}
