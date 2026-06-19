import { v4 as uuidv4 } from "uuid";
import { buildBrandContextBlock } from "@/lib/prompts/celebr8BrandPrompt";
import { buildAllPlatformGuidelines } from "@/lib/prompts/platformPrompts";
import {
  getLLMProvider,
  getOrchestratorProvider,
  getReasoningProvider,
} from "@/lib/llm/providerFactory";
import { HermesAdapter } from "@/lib/llm/hermesAdapter";
import { checkHermesHealth } from "@/lib/llm/hermesHealth";
import { isBillingError } from "@/lib/llm/errorMessages";
import { LLMProvider, LLMProviderError } from "@/lib/llm/types";
import {
  CampaignInput,
  GeneratedCampaign,
  SocialPlatform,
  SocialPost,
} from "@/lib/types/socialContent";

interface RawCampaignResponse {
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

const VALID_PLATFORMS = new Set<SocialPlatform>([
  "instagram",
  "facebook",
  "linkedin",
  "tiktok",
  "youtube_shorts",
  "pinterest",
  "blog",
  "email",
]);

function buildCampaignPrompt(
  input: CampaignInput,
  postsPerPlatform: number,
): string {
  const platformCounts = `
Generate exactly this many posts per platform:
- instagram: ${postsPerPlatform}
- facebook: ${postsPerPlatform}
- linkedin: ${postsPerPlatform}
- tiktok: ${postsPerPlatform}
- youtube_shorts: ${postsPerPlatform}
- pinterest: ${postsPerPlatform}
- blog: ${Math.min(postsPerPlatform, 3)} (blog post ideas)
- email: ${Math.min(postsPerPlatform, 3)} (newsletter snippets)
`;

  return `
${buildBrandContextBlock()}

## Platform-Specific Guidelines
${buildAllPlatformGuidelines()}

## Campaign Brief
- Campaign goal: ${input.campaignGoal}
- Target audience: ${input.targetAudience}
- Content theme: ${input.theme}
- Tone: ${input.tone}
${input.notes ? `- Additional notes: ${input.notes}` : ""}

${platformCounts}

Also provide:
- suggestedHashtags: 10–15 brand-relevant hashtag options for the overall campaign
- suggestedCtas: 5–8 CTA options the team can reuse across posts

## Output Format
Return ONLY valid JSON matching this schema (no markdown, no commentary):
{
  "posts": [
    {
      "platform": "instagram|facebook|linkedin|tiktok|youtube_shorts|pinterest|blog|email",
      "hook": "string — title or opening hook",
      "copy": "string — main body copy or script",
      "cta": "string — call to action",
      "hashtags": ["string"],
      "suggestedVisual": "string — colors, imagery, layout, format",
      "toneLabel": "string",
      "targetAudience": "string",
      "campaignGoal": "string"
    }
  ],
  "suggestedHashtags": ["string"],
  "suggestedCtas": ["string"]
}

Every post must include all fields. Set toneLabel, targetAudience, and campaignGoal on each post from the campaign brief.
`.trim();
}

function normalizePosts(
  raw: RawCampaignResponse,
  input: CampaignInput,
): SocialPost[] {
  return raw.posts
    .filter((p) => VALID_PLATFORMS.has(p.platform as SocialPlatform))
    .map((p) => ({
      platform: p.platform as SocialPlatform,
      hook: p.hook?.trim() ?? "",
      copy: p.copy?.trim() ?? "",
      cta: p.cta?.trim() ?? "",
      hashtags: Array.isArray(p.hashtags) ? p.hashtags : [],
      suggestedVisual: p.suggestedVisual?.trim() ?? "",
      toneLabel: p.toneLabel?.trim() || input.tone,
      targetAudience: p.targetAudience?.trim() || input.targetAudience,
      campaignGoal: p.campaignGoal?.trim() || input.campaignGoal,
    }));
}

function parseCampaignResponse(content: string): RawCampaignResponse {
  const trimmed = content.trim();
  const jsonStart = trimmed.indexOf("{");
  const jsonEnd = trimmed.lastIndexOf("}");

  if (jsonStart === -1 || jsonEnd === -1) {
    throw new LLMProviderError(
      "Model returned invalid JSON. Expected a JSON object with posts array.",
      "parser",
    );
  }

  const jsonStr = trimmed.slice(jsonStart, jsonEnd + 1);

  try {
    return JSON.parse(jsonStr) as RawCampaignResponse;
  } catch (error) {
    throw new LLMProviderError(
      "Failed to parse campaign JSON from model response.",
      "parser",
      error,
    );
  }
}

async function generateWithProvider(
  provider: LLMProvider,
  input: CampaignInput,
): Promise<{ raw: RawCampaignResponse; providerName: string }> {
  const postsPerPlatform = Math.min(Math.max(input.postsPerPlatform, 1), 10);
  const systemPrompt = buildCampaignPrompt(input, postsPerPlatform);

  const result = await provider.complete({
    messages: [
      {
        role: "system",
        content:
          "You are an expert social media content strategist for Celebr8.life. Return only valid JSON.",
      },
      { role: "user", content: systemPrompt },
    ],
    temperature: 0.75,
    maxTokens: 12000,
    jsonMode: true,
  });

  const raw = parseCampaignResponse(result.content);
  return { raw, providerName: result.provider };
}

/**
 * Orchestrated generation workflow:
 * - Prefer Hermes Agent when configured AND gateway is reachable (DeepSeek backend via hermes setup)
 * - Fall back to direct DeepSeek when Hermes is unavailable
 */
export async function generateSocialCampaign(
  input: CampaignInput,
): Promise<GeneratedCampaign> {
  let provider: LLMProvider;
  let orchestrationNote = "";

  const hermes = getOrchestratorProvider();
  const hermesHealth =
    hermes instanceof HermesAdapter ? await checkHermesHealth() : null;

  if (hermes && hermesHealth?.reachable) {
    provider = hermes;
    orchestrationNote = "hermes-orchestrated (deepseek-via-hermes-setup)";
  } else {
    try {
      provider = getReasoningProvider();
      if (hermesHealth?.configured && !hermesHealth.reachable) {
        orchestrationNote = "deepseek-direct (hermes-unreachable)";
      }
    } catch {
      provider = getLLMProvider();
    }
  }

  try {
    const { raw, providerName } = await generateWithProvider(provider, input);
    const posts = normalizePosts(raw, input);

    if (posts.length === 0) {
      throw new LLMProviderError(
        "Generation completed but no valid posts were returned.",
        providerName,
      );
    }

    return {
      id: uuidv4(),
      createdAt: new Date().toISOString(),
      input,
      posts,
      suggestedHashtags: raw.suggestedHashtags ?? [],
      suggestedCtas: raw.suggestedCtas ?? [],
      provider: orchestrationNote || providerName,
    };
  } catch (error) {
    const canFallbackToDeepSeek =
      provider.name === "hermes" &&
      error instanceof LLMProviderError &&
      !isBillingError(error.cause ?? error);

    if (canFallbackToDeepSeek) {
      try {
        const fallback = getReasoningProvider();
        if (fallback.name === "deepseek") {
          const { raw, providerName } = await generateWithProvider(
            fallback,
            input,
          );
          const posts = normalizePosts(raw, input);
          if (posts.length > 0) {
            return {
              id: uuidv4(),
              createdAt: new Date().toISOString(),
              input,
              posts,
              suggestedHashtags: raw.suggestedHashtags ?? [],
              suggestedCtas: raw.suggestedCtas ?? [],
              provider: `${providerName} (hermes-fallback)`,
            };
          }
        }
      } catch {
        // Fall through to original error
      }
    }

    if (error instanceof LLMProviderError) throw error;

    throw new LLMProviderError(
      "Campaign generation failed unexpectedly.",
      provider.name,
      error,
    );
  }
}
