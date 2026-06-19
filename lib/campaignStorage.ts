import { promises as fs } from "fs";
import path from "path";
import { GeneratedCampaign } from "@/lib/types/socialContent";

const CAMPAIGNS_DIR = path.join(process.cwd(), "data", "generated-campaigns");

export async function ensureCampaignsDir(): Promise<void> {
  await fs.mkdir(CAMPAIGNS_DIR, { recursive: true });
}

export async function saveCampaignToFile(
  campaign: GeneratedCampaign,
): Promise<string> {
  await ensureCampaignsDir();
  const filename = `campaign-${campaign.id}.json`;
  const filepath = path.join(CAMPAIGNS_DIR, filename);
  await fs.writeFile(filepath, JSON.stringify(campaign, null, 2), "utf-8");
  return filename;
}

export async function listSavedCampaigns(): Promise<string[]> {
  try {
    await ensureCampaignsDir();
    const files = await fs.readdir(CAMPAIGNS_DIR);
    return files.filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
}
