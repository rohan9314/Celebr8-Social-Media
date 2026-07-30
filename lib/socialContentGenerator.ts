import { v4 as uuidv4 } from "uuid";
import { buildBrandContextBlock } from "@/lib/prompts/celebr8BrandPrompt";
import { buildAllPlatformGuidelines } from "@/lib/prompts/platformPrompts";
import {
  getHermesWorkflowCompletionProvider,
  getLLMProvider,
  getOrchestratorProvider,
  getReasoningProvider,
} from "@/lib/llm/providerFactory";
import { HermesAdapter } from "@/lib/llm/hermesAdapter";
import { checkHermesHealth } from "@/lib/llm/hermesHealth";
import { parseCampaignResponse, RawCampaignResponse } from "@/lib/parseCampaignJson";
import { LLMProvider, LLMProviderError } from "@/lib/llm/types";
import {
  CampaignInput,
  GeneratedCampaign,
  SocialPlatform,
  SocialPost,
} from "@/lib/types/socialContent";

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

function buildSystemPrompt(providerName: string): string {
  const base =
    "You are an expert social media content strategist for Celebr8.life.";

  if (providerName === "hermes") {
    return `${base} Do NOT use tools. Do NOT write explanations. Respond with a single raw JSON object only — no markdown fences, no commentary, no preamble. The JSON must include a posts array.`;
  }

  return `${base} Return only valid JSON.`;
}

async function generateWithProvider(
  provider: LLMProvider,
  input: CampaignInput,
): Promise<{ raw: RawCampaignResponse; providerName: string }> {
  const postsPerPlatform = Math.min(Math.max(input.postsPerPlatform, 1), 10);
  const userPrompt = buildCampaignPrompt(input, postsPerPlatform);
  const systemPrompt = buildSystemPrompt(provider.name);

  const attempt = async (extraUserInstruction?: string) => {
    const result = await provider.complete({
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: extraUserInstruction
            ? `${userPrompt}\n\n${extraUserInstruction}`
            : userPrompt,
        },
      ],
      temperature: provider.name === "hermes" ? 0.5 : 0.75,
      maxTokens: 12000,
      jsonMode: true,
    });

    return parseCampaignResponse(result.content);
  };

  try {
    const raw = await attempt();
    return { raw, providerName: provider.name };
  } catch (error) {
    if (
      error instanceof LLMProviderError &&
      error.provider === "parser" &&
      provider.name === "hermes"
    ) {
      const raw = await attempt(
        "CRITICAL: Your previous answer was not valid JSON. Return ONLY one JSON object with keys posts, suggestedHashtags, and suggestedCtas. No markdown. No tools. No text before or after the JSON.",
      );
      return { raw, providerName: provider.name };
    }
    throw error;
  }
}

/**
 * Orchestrated generation workflow:
 * - When Hermes gateway is up, use Nous Portal (or DeepSeek) for structured JSON
 * - Hermes Agent API is not used for completions — it returns prose/tools
 * - Fall back to direct providers when Hermes is unavailable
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
    const completionProvider = getHermesWorkflowCompletionProvider();
    if (completionProvider) {
      provider = completionProvider;
      orchestrationNote =
        completionProvider.name === "nous-portal"
          ? "nous-portal (hermes-workflow)"
          : `${completionProvider.name} (hermes-workflow)`;
    } else {
      provider = hermes;
      orchestrationNote = "hermes-agent (may return prose — add NOUS_API_KEY)";
    }
  } else {
    try {
      provider = getReasoningProvider();
      if (hermesHealth?.configured && !hermesHealth.reachable) {
        orchestrationNote =
          provider.name === "nous-portal"
            ? "nous-portal (hermes-unreachable)"
            : `${provider.name} (hermes-unreachable)`;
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
    const preferHermesOnly = process.env.LLM_PROVIDER === "hermes";
    const canFallbackOnParseError =
      provider.name === "hermes" &&
      error instanceof LLMProviderError &&
      error.provider === "parser";

    const canFallbackToDeepSeek =
      !preferHermesOnly && canFallbackOnParseError;

    if (canFallbackOnParseError) {
      const nousFallback = getHermesWorkflowCompletionProvider();
      if (nousFallback && nousFallback.name !== provider.name) {
        try {
          const { raw, providerName } = await generateWithProvider(
            nousFallback,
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
              provider: `${providerName} (hermes-json-fallback)`,
            };
          }
        } catch {
          // continue
        }
      }
    }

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
