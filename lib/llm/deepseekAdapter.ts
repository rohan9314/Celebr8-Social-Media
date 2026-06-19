import OpenAI from "openai";
import { toLLMProviderError } from "./errorMessages";
import {
  LLMCompletionOptions,
  LLMCompletionResult,
  LLMProvider,
  LLMProviderError,
} from "./types";

/**
 * DeepSeek adapter — OpenAI-compatible chat completions API.
 *
 * TODO: Set DEEPSEEK_API_KEY in .env.local to enable live generation.
 * Docs: https://api-docs.deepseek.com/api/create-chat-completion
 */
export class DeepSeekAdapter implements LLMProvider {
  readonly name = "deepseek";

  private get client(): OpenAI | null {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) return null;

    return new OpenAI({
      apiKey,
      baseURL: process.env.DEEPSEEK_API_URL ?? "https://api.deepseek.com",
    });
  }

  isConfigured(): boolean {
    return Boolean(process.env.DEEPSEEK_API_KEY);
  }

  async complete(options: LLMCompletionOptions): Promise<LLMCompletionResult> {
    const client = this.client;
    if (!client) {
      throw new LLMProviderError(
        "DeepSeek is not configured. Set DEEPSEEK_API_KEY in .env.local.",
        this.name,
      );
    }

    const model = process.env.DEEPSEEK_MODEL ?? "deepseek-v4-pro";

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
        throw new LLMProviderError("DeepSeek returned an empty response.", this.name);
      }

      return { content, provider: this.name, model };
    } catch (error) {
      throw toLLMProviderError(this.name, error, "deepseek");
    }
  }
}
