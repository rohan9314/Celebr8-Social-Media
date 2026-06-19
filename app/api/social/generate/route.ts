import { NextRequest, NextResponse } from "next/server";
import { generateSocialCampaign } from "@/lib/socialContentGenerator";
import { LLMProviderError } from "@/lib/llm/types";
import { CampaignInput } from "@/lib/types/socialContent";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<CampaignInput>;

    if (!body.campaignGoal || !body.targetAudience || !body.theme) {
      return NextResponse.json(
        { error: "campaignGoal, targetAudience, and theme are required." },
        { status: 400 },
      );
    }

    const input: CampaignInput = {
      campaignGoal: body.campaignGoal,
      targetAudience: body.targetAudience,
      theme: body.theme,
      tone: body.tone ?? "Warm and compassionate",
      postsPerPlatform: Math.min(Math.max(Number(body.postsPerPlatform) || 5, 1), 10),
      notes: body.notes,
    };

    const campaign = await generateSocialCampaign(input);

    return NextResponse.json({ campaign });
  } catch (error) {
    if (error instanceof LLMProviderError) {
      return NextResponse.json(
        {
          error: error.message,
          provider: error.provider,
        },
        { status: 502 },
      );
    }

    console.error("Campaign generation error:", error);
    return NextResponse.json(
      { error: "An unexpected error occurred during generation." },
      { status: 500 },
    );
  }
}
