import OpenAI from "openai";
import { toLLMProviderError } from "./errorMessages";
import {
  LLMCompletionOptions,
  LLMCompletionResult,
  LLMProvider,
  LLMProviderError,
} from "./types";

/**
 * Nous Portal inference API — reliable JSON completions using subscription credits.
 * Use this instead of the Hermes Agent API for structured campaign generation.
 *
 * Set in .env.local:
 *   NOUS_API_KEY=sk-nous-...
 *   NOUS_API_URL=https://inference-api.nousresearch.com/v1
 *   NOUS_MODEL=deepseek/deepseek-v4-pro
 */
export class NousPortalAdapter implements LLMProvider {
  readonly name = "nous-portal";

  private get client(): OpenAI | null {
    const apiKey = process.env.NOUS_API_KEY;
    if (!apiKey) return null;

    return new OpenAI({
      apiKey,
      baseURL:
        process.env.NOUS_API_URL ?? "https://inference-api.nousresearch.com/v1",
      timeout: Number(process.env.LLM_COMPLETION_TIMEOUT_MS ?? "90000"),
      maxRetries: 1,
    });
  }

  isConfigured(): boolean {
    return Boolean(process.env.NOUS_API_KEY);
  }

  async complete(options: LLMCompletionOptions): Promise<LLMCompletionResult> {
    const client = this.client;
    if (!client) {
      throw new LLMProviderError(
        "Nous Portal is not configured. Set NOUS_API_KEY in .env.local (same sk-nous-... key as ~/.hermes/.env).",
        this.name,
      );
    }

    const model =
      process.env.NOUS_MODEL ?? "deepseek/deepseek-v4-pro";

    try {
      const response = await client.chat.completions.create({
        model,
        messages: options.messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 8192,
        ...(options.jsonMode
          ? { response_format: { type: "json_object" as const } }
          : {}),
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new LLMProviderError(
          "Nous Portal returned an empty response.",
          this.name,
        );
      }

      return { content, provider: this.name, model };
    } catch (error) {
      throw toLLMProviderError(this.name, error, "deepseek");
    }
  }
}
