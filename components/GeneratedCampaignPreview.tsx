"use client";

import { useCallback, useState } from "react";
import {
  GeneratedCampaign,
  PLATFORM_LABELS,
  PLATFORM_ORDER,
  SocialPost,
} from "@/lib/types/socialContent";

interface GeneratedCampaignPreviewProps {
  campaign: GeneratedCampaign | null;
  onExport: () => void;
  onSave: () => void;
  isSaving: boolean;
  saveMessage: string | null;
}

function formatPostForClipboard(post: SocialPost): string {
  const hashtags = post.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  return [
    `[${PLATFORM_LABELS[post.platform]}]`,
    `Hook: ${post.hook}`,
    "",
    post.copy,
    "",
    `CTA: ${post.cta}`,
    hashtags ? `Hashtags: ${hashtags}` : "",
    `Visual: ${post.suggestedVisual}`,
    `Tone: ${post.toneLabel} | Audience: ${post.targetAudience}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function PostCard({ post }: { post: SocialPost }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(formatPostForClipboard(post));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [post]);

  return (
    <article className="rounded-xl border border-celebr8-primary/15 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <span className="inline-block rounded-full bg-celebr8-primary/10 px-2.5 py-0.5 text-xs font-semibold text-celebr8-dark">
            {PLATFORM_LABELS[post.platform]}
          </span>
          <h4 className="mt-2 font-semibold text-celebr8-dark">{post.hook}</h4>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="shrink-0 rounded-md border border-celebr8-primary/25 px-3 py-1.5 text-xs font-medium text-celebr8-dark transition hover:bg-celebr8-primary/5"
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>

      <p className="mb-3 whitespace-pre-wrap text-sm leading-relaxed text-celebr8-text">
        {post.copy}
      </p>

      <div className="space-y-2 text-xs text-celebr8-muted">
        <p>
          <span className="font-semibold text-celebr8-dark">CTA:</span> {post.cta}
        </p>
        {post.hashtags.length > 0 && (
          <p>
            <span className="font-semibold text-celebr8-dark">Hashtags:</span>{" "}
            {post.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}
          </p>
        )}
        <p>
          <span className="font-semibold text-celebr8-dark">Visual:</span>{" "}
          {post.suggestedVisual}
        </p>
        <p>
          <span className="font-semibold text-celebr8-dark">Tone:</span>{" "}
          {post.toneLabel} ·{" "}
          <span className="font-semibold text-celebr8-dark">Audience:</span>{" "}
          {post.targetAudience}
        </p>
      </div>
    </article>
  );
}

export default function GeneratedCampaignPreview({
  campaign,
  onExport,
  onSave,
  isSaving,
  saveMessage,
}: GeneratedCampaignPreviewProps) {
  if (!campaign) {
    return (
      <div className="rounded-2xl border border-dashed border-celebr8-primary/25 bg-celebr8-surface/50 p-8 text-center">
        <p className="text-sm text-celebr8-muted">
          Generated content will appear here, grouped by platform.
        </p>
      </div>
    );
  }

  const postsByPlatform = PLATFORM_ORDER.map((platform) => ({
    platform,
    posts: campaign.posts.filter((p) => p.platform === platform),
  })).filter((group) => group.posts.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-celebr8-primary/15 bg-celebr8-surface p-4">
        <div>
          <h2 className="text-lg font-semibold text-celebr8-dark">
            Generated Campaign
          </h2>
          <p className="text-xs text-celebr8-muted">
            {campaign.posts.length} posts · Provider: {campaign.provider} ·{" "}
            {new Date(campaign.createdAt).toLocaleString()}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onExport}
            className="rounded-lg border border-celebr8-primary/25 px-4 py-2 text-sm font-medium text-celebr8-dark transition hover:bg-celebr8-primary/5"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="rounded-lg bg-celebr8-gold px-4 py-2 text-sm font-semibold text-celebr8-dark transition hover:brightness-95 disabled:opacity-60"
          >
            {isSaving ? "Saving…" : "Save Locally"}
          </button>
        </div>
      </div>

      {saveMessage && (
        <p className="rounded-lg bg-celebr8-primary/10 px-4 py-2 text-sm text-celebr8-dark">
          {saveMessage}
        </p>
      )}

      {(campaign.suggestedHashtags.length > 0 ||
        campaign.suggestedCtas.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {campaign.suggestedHashtags.length > 0 && (
            <div className="rounded-xl border border-celebr8-primary/15 bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold text-celebr8-dark">
                Suggested Hashtags
              </h3>
              <p className="text-sm text-celebr8-muted">
                {campaign.suggestedHashtags
                  .map((h) => (h.startsWith("#") ? h : `#${h}`))
                  .join(" ")}
              </p>
            </div>
          )}
          {campaign.suggestedCtas.length > 0 && (
            <div className="rounded-xl border border-celebr8-primary/15 bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold text-celebr8-dark">
                Suggested CTAs
              </h3>
              <ul className="list-inside list-disc text-sm text-celebr8-muted">
                {campaign.suggestedCtas.map((cta) => (
                  <li key={cta}>{cta}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {postsByPlatform.map(({ platform, posts }) => (
        <section key={platform}>
          <h3 className="mb-3 text-base font-semibold text-celebr8-dark">
            {PLATFORM_LABELS[platform]}
            <span className="ml-2 text-sm font-normal text-celebr8-muted">
              ({posts.length})
            </span>
          </h3>
          <div className="grid gap-4 lg:grid-cols-2">
            {posts.map((post, index) => (
              <PostCard key={`${platform}-${index}`} post={post} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
