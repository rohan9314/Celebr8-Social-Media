import OpenAI from "openai";
import { LLMProviderError } from "./types";

function getErrorMessage(error: unknown): string {
  if (error instanceof OpenAI.APIError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

function getErrorStatus(error: unknown): number | undefined {
  if (error instanceof OpenAI.APIError) return error.status;
  return undefined;
}

export function isBillingError(error: unknown): boolean {
  const status = getErrorStatus(error);
  const message = getErrorMessage(error).toLowerCase();
  return (
    status === 402 ||
    message.includes("insufficient balance") ||
    message.includes("insufficient_quota") ||
    message.includes("billing")
  );
}

export function isProviderConfigError(error: unknown): boolean {
  const message = getErrorMessage(error).toLowerCase();
  return message.includes("no inference provider") || message.includes("inference provider");
}

export function toLLMProviderError(
  provider: string,
  error: unknown,
  context: "hermes" | "deepseek" = "deepseek",
): LLMProviderError {
  if (error instanceof LLMProviderError) return error;

  const message = getErrorMessage(error);

  if (isBillingError(error)) {
    return new LLMProviderError(
      "DeepSeek account has insufficient balance. Add credits at https://platform.deepseek.com — the same API key is used by Hermes and this app.",
      provider,
      error,
    );
  }

  if (context === "hermes" && isProviderConfigError(error)) {
    return new LLMProviderError(
      "Hermes has no inference provider configured. Add DEEPSEEK_API_KEY to ~/.hermes/.env, set model provider to deepseek, then restart hermes gateway.",
      provider,
      error,
    );
  }

  if (context === "hermes") {
    return new LLMProviderError(
      `Hermes Agent request failed: ${message}`,
      provider,
      error,
    );
  }

  return new LLMProviderError(
    `DeepSeek API request failed: ${message}. Check DEEPSEEK_API_KEY and account balance.`,
    provider,
    error,
  );
}
