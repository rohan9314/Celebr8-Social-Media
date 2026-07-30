import { LLMProviderError } from "@/lib/llm/types";

export interface RawCampaignResponse {
  posts: Array<{
    platform: string;
    hook: string;
    copy: string;
    cta: string;
    hashtags: string[];
    suggestedVisual: string;
    toneLabel: string;
    targetAudience: string;
    campaignGoal: string;
  }>;
  suggestedHashtags: string[];
  suggestedCtas: string[];
}

function stripCodeFences(content: string): string {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  return content.trim();
}

function extractBalancedJsonObject(content: string): string | null {
  const start = content.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < content.length; i++) {
    const char = content[i];

    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === "{") depth++;
    if (char === "}") {
      depth--;
      if (depth === 0) {
        return content.slice(start, i + 1);
      }
    }
  }

  return null;
}

function tryParse(jsonStr: string): RawCampaignResponse | null {
  try {
    const parsed = JSON.parse(jsonStr) as RawCampaignResponse;
    if (!parsed || !Array.isArray(parsed.posts)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCampaignResponse(content: string): RawCampaignResponse {
  if (!content?.trim()) {
    throw new LLMProviderError(
      "Model returned an empty response. Hermes may have used tools instead of returning JSON — retry generation.",
      "parser",
    );
  }

  const candidates = [
    stripCodeFences(content),
    content.trim(),
    extractBalancedJsonObject(stripCodeFences(content)),
    extractBalancedJsonObject(content),
  ].filter((c): c is string => Boolean(c));

  const unique = [...new Set(candidates)];

  for (const candidate of unique) {
    const parsed = tryParse(candidate);
    if (parsed) return parsed;
  }

  throw new LLMProviderError(
    "Model returned invalid JSON. Expected a JSON object with a posts array. Try again — Hermes sometimes returns prose instead of JSON on the first attempt.",
    "parser",
  );
}
