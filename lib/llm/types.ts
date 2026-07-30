export interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LLMCompletionOptions {
  messages: LLMMessage[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

export interface LLMCompletionResult {
  content: string;
  provider: string;
  model: string;
}

export interface LLMProvider {
  readonly name: string;
  isConfigured(): boolean;
  complete(options: LLMCompletionOptions): Promise<LLMCompletionResult>;
}

export type LLMProviderType = "hermes" | "nous-portal" | "deepseek" | "openai";

export class LLMProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "LLMProviderError";
  }
}
