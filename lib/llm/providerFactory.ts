import { DeepSeekAdapter } from "./deepseekAdapter";
import { HermesAdapter } from "./hermesAdapter";
import { NousPortalAdapter } from "./nousPortalAdapter";
import { OpenAIAdapter } from "./openaiAdapter";
import { LLMProvider, LLMProviderError, LLMProviderType } from "./types";

const adapters: Record<LLMProviderType, () => LLMProvider> = {
  hermes: () => new HermesAdapter(),
  "nous-portal": () => new NousPortalAdapter(),
  deepseek: () => new DeepSeekAdapter(),
  openai: () => new OpenAIAdapter(),
};

export function getConfiguredProviderType(): LLMProviderType | null {
  const explicit = process.env.LLM_PROVIDER as LLMProviderType | undefined;
  if (explicit && adapters[explicit]?.().isConfigured()) {
    return explicit;
  }

  const priority: LLMProviderType[] = [
    "nous-portal",
    "hermes",
    "deepseek",
    "openai",
  ];
  for (const type of priority) {
    if (adapters[type]().isConfigured()) {
      return type;
    }
  }

  return null;
}

export function getLLMProvider(preferred?: LLMProviderType): LLMProvider {
  if (preferred) {
    const provider = adapters[preferred]();
    if (provider.isConfigured()) return provider;
    throw new LLMProviderError(
      `Preferred provider "${preferred}" is not configured.`,
      preferred,
    );
  }

  const configured = getConfiguredProviderType();
  if (!configured) {
    throw new LLMProviderError(
      "No LLM provider configured. Set NOUS_API_KEY, HERMES_API_KEY, DEEPSEEK_API_KEY, or OPENAI_API_KEY in .env.local.",
      "none",
    );
  }

  return adapters[configured]();
}

export function getOrchestratorProvider(): LLMProvider | null {
  const hermes = new HermesAdapter();
  if (hermes.isConfigured()) return hermes;
  return null;
}

/** Best provider for structured JSON generation in the Hermes workflow. */
export function getHermesWorkflowCompletionProvider(): LLMProvider | null {
  const nous = new NousPortalAdapter();
  if (nous.isConfigured()) return nous;

  const deepseek = new DeepSeekAdapter();
  if (deepseek.isConfigured()) return deepseek;

  return null;
}

export function getReasoningProvider(): LLMProvider {
  const nous = new NousPortalAdapter();
  if (nous.isConfigured()) return nous;

  const deepseek = new DeepSeekAdapter();
  if (deepseek.isConfigured()) return deepseek;

  const openai = new OpenAIAdapter();
  if (openai.isConfigured()) return openai;

  const hermes = new HermesAdapter();
  if (hermes.isConfigured()) return hermes;

  throw new LLMProviderError(
    "No reasoning provider available. Configure NOUS_API_KEY, DEEPSEEK_API_KEY, or another LLM provider.",
    "none",
  );
}
