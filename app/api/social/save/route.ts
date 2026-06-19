import { NextRequest, NextResponse } from "next/server";
import { saveCampaignToFile } from "@/lib/campaignStorage";
import { GeneratedCampaign } from "@/lib/types/socialContent";

export async function POST(request: NextRequest) {
  try {
    const campaign = (await request.json()) as GeneratedCampaign;

    if (!campaign?.id || !campaign?.posts) {
      return NextResponse.json(
        { error: "Invalid campaign payload." },
        { status: 400 },
      );
    }

    const filename = await saveCampaignToFile(campaign);

    return NextResponse.json({
      success: true,
      filename,
      path: `data/generated-campaigns/${filename}`,
    });
  } catch (error) {
    console.error("Campaign save error:", error);
    return NextResponse.json(
      { error: "Failed to save campaign to disk." },
      { status: 500 },
    );
  }
}
