import { SocialPlatform } from "@/lib/types/socialContent";

export interface PlatformPromptConfig {
  platform: SocialPlatform;
  label: string;
  guidelines: string;
  formatNotes: string;
}

export const PLATFORM_PROMPTS: Record<SocialPlatform, PlatformPromptConfig> = {
  instagram: {
    platform: "instagram",
    label: "Instagram",
    guidelines: `
- Write scroll-stopping hooks in the first line
- Keep captions concise but meaningful (100–200 words max)
- Use line breaks for readability
- Include a soft, inviting CTA
- Suggest carousel, reel, or single-image formats
- 3–8 relevant hashtags per post (not spammy)
    `.trim(),
    formatNotes: "Caption with hook, body, CTA, and hashtags.",
  },

  facebook: {
    platform: "facebook",
    label: "Facebook",
    guidelines: `
- Slightly longer, conversational copy (150–250 words)
- Community-focused language — invite sharing and comments
- Can include a question to spark engagement
- Warm storytelling angle works well
- 2–5 hashtags optional (Facebook uses them lightly)
    `.trim(),
    formatNotes: "Post with hook, story-driven body, CTA, optional hashtags.",
  },

  linkedin: {
    platform: "linkedin",
    label: "LinkedIn",
    guidelines: `
- Professional but human tone — thought leadership, not corporate brochure
- Open with a compelling insight or question
- 150–300 words; short paragraphs
- Relevant for nonprofits, partners, community leaders, and B2B outreach
- Minimal hashtags (2–4 professional tags)
- Avoid grief exploitation; focus on impact, legacy, and community value
    `.trim(),
    formatNotes: "Professional post with hook, insight/body, CTA, hashtags.",
  },

  tiktok: {
    platform: "tiktok",
    label: "TikTok",
    guidelines: `
- Write as a short video script (15–60 seconds)
- Strong hook in first 3 seconds
- Conversational, spoken-word style
- Include [visual cues] and [on-screen text] suggestions
- Trend-aware but authentic — no forced viral language
- End with a clear verbal CTA
- 3–5 hashtags
    `.trim(),
    formatNotes: "Script with hook, scenes/beats, spoken copy, CTA, hashtags.",
  },

  youtube_shorts: {
    platform: "youtube_shorts",
    label: "YouTube Shorts",
    guidelines: `
- Vertical video script (30–60 seconds)
- Hook in first 2 seconds
- Clear narrative arc: problem → insight → invitation
- Include [B-roll] and [text overlay] suggestions
- Spoken, natural delivery
- End with subscribe/visit CTA
- 3–5 hashtags in description style
    `.trim(),
    formatNotes: "Short-form video script with hook, beats, CTA, hashtags.",
  },

  pinterest: {
    platform: "pinterest",
    label: "Pinterest",
    guidelines: `
- SEO-friendly pin description (100–200 words)
- Inspirational, save-worthy language
- Include keywords naturally (memory keeping, legacy, tribute, celebration)
- Suggest vertical pin dimensions and text overlay on image
- Soft CTA to learn more
- 3–6 hashtags
    `.trim(),
    formatNotes: "Pin title/hook, description, CTA, hashtags, visual spec.",
  },

  blog: {
    platform: "blog",
    label: "Blog",
    guidelines: `
- Provide a blog post IDEA (title + angle + outline snippet)
- 2–3 sentence summary of the post concept
- Include a suggested intro paragraph snippet (50–100 words)
- SEO-friendly title without clickbait
- Educational, helpful, or story-driven — not promotional fluff
    `.trim(),
    formatNotes: "Title/hook, concept summary, intro snippet, CTA, visual direction.",
  },

  email: {
    platform: "email",
    label: "Email Newsletter",
    guidelines: `
- Newsletter snippet (subject line as hook + 80–150 word body)
- Personal, warm tone — like writing to a community member
- One clear CTA button text suggestion
- Avoid spam trigger words
- Can reference seasonal moments, milestones, or community stories
    `.trim(),
    formatNotes: "Subject/hook, body copy, CTA, optional hashtags as tags.",
  },
};

export function getPlatformPrompt(platform: SocialPlatform): PlatformPromptConfig {
  return PLATFORM_PROMPTS[platform];
}

export function buildAllPlatformGuidelines(): string {
  return Object.values(PLATFORM_PROMPTS)
    .map(
      (p) =>
        `### ${p.label} (${p.platform})\n${p.guidelines}\nFormat: ${p.formatNotes}`,
    )
    .join("\n\n");
}
