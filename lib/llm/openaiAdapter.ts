import OpenAI from "openai";
import {
  LLMCompletionOptions,
  LLMCompletionResult,
  LLMProvider,
  LLMProviderError,
} from "./types";

/** Optional OpenAI adapter for future swap-in. Set OPENAI_API_KEY to enable. */
export class OpenAIAdapter implements LLMProvider {
  readonly name = "openai";

  private get client(): OpenAI | null {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;

    return new OpenAI({ apiKey });
  }

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  async complete(options: LLMCompletionOptions): Promise<LLMCompletionResult> {
    const client = this.client;
    if (!client) {
      throw new LLMProviderError(
        "OpenAI is not configured. Set OPENAI_API_KEY in .env.local.",
        this.name,
      );
    }

    const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";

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
        throw new LLMProviderError("OpenAI returned an empty response.", this.name);
      }

      return { content, provider: this.name, model };
    } catch (error) {
      if (error instanceof LLMProviderError) throw error;
      throw new LLMProviderError("OpenAI API request failed.", this.name, error);
    }
  }
}
