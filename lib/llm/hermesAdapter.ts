import OpenAI from "openai";
import { checkHermesHealth } from "./hermesHealth";
import { toLLMProviderError } from "./errorMessages";
import {
  LLMCompletionOptions,
  LLMCompletionResult,
  LLMProvider,
  LLMProviderError,
} from "./types";

/**
 * Hermes Agent adapter — OpenAI-compatible API server.
 *
 * Hermes uses DeepSeek (or another provider) configured via `hermes setup`.
 * This app talks to Hermes; DeepSeek credentials live in ~/.hermes/, not here.
 *
 * Setup:
 * 1. Install: curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
 * 2. Run: hermes setup → Quick Setup → DeepSeek → https://api.deepseek.com → deepseek-v4-pro
 * 3. In ~/.hermes/.env: API_SERVER_ENABLED=true, API_SERVER_KEY=your-key
 * 4. Run: hermes gateway
 * 5. In .env.local: HERMES_API_KEY=<same as API_SERVER_KEY>, HERMES_API_URL=http://127.0.0.1:8642/v1
 *
 * Docs: https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server
 */
export class HermesAdapter implements LLMProvider {
  readonly name = "hermes";

  private get client(): OpenAI | null {
    const apiKey = process.env.HERMES_API_KEY;
    const baseURL = process.env.HERMES_API_URL ?? "http://127.0.0.1:8642/v1";

    if (!apiKey) return null;

    return new OpenAI({
      apiKey,
      baseURL,
      timeout: 180_000,
    });
  }

  isConfigured(): boolean {
    return Boolean(process.env.HERMES_API_KEY);
  }

  async isReachable(): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const health = await checkHermesHealth();
    return health.reachable;
  }

  async complete(options: LLMCompletionOptions): Promise<LLMCompletionResult> {
    const client = this.client;
    if (!client) {
      throw new LLMProviderError(
        "Hermes Agent is not configured. Set HERMES_API_KEY in .env.local (match API_SERVER_KEY from ~/.hermes/.env).",
        this.name,
      );
    }

    const health = await checkHermesHealth();
    if (!health.reachable) {
      throw new LLMProviderError(
        health.error ??
          "Hermes gateway is not running. Install Hermes, run hermes setup, then hermes gateway.",
        this.name,
      );
    }

    const model = process.env.HERMES_MODEL ?? health.model ?? "hermes-agent";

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
        throw new LLMProviderError("Hermes returned an empty response.", this.name);
      }

      return { content, provider: this.name, model };
    } catch (error) {
      throw toLLMProviderError(this.name, error, "hermes");
    }
  }
}
