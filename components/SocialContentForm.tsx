"use client";

import { useState } from "react";
import {
  CAMPAIGN_GOALS,
  CampaignInput,
  CONTENT_THEMES,
  TARGET_AUDIENCES,
  TONE_OPTIONS,
} from "@/lib/types/socialContent";

interface SocialContentFormProps {
  onSubmit: (input: CampaignInput) => void;
  isLoading: boolean;
}

export default function SocialContentForm({
  onSubmit,
  isLoading,
}: SocialContentFormProps) {
  const [campaignGoal, setCampaignGoal] = useState<string>(CAMPAIGN_GOALS[0]);
  const [targetAudience, setTargetAudience] = useState<string>(TARGET_AUDIENCES[0]);
  const [theme, setTheme] = useState<string>(CONTENT_THEMES[0]);
  const [tone, setTone] = useState<string>(TONE_OPTIONS[0]);
  const [postsPerPlatform, setPostsPerPlatform] = useState(5);
  const [notes, setNotes] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({
      campaignGoal,
      targetAudience,
      theme,
      tone,
      postsPerPlatform,
      notes: notes.trim() || undefined,
    });
  }

  const selectClass =
    "w-full rounded-lg border border-celebr8-primary/20 bg-white px-3 py-2 text-sm text-celebr8-text focus:border-celebr8-primary focus:outline-none focus:ring-2 focus:ring-celebr8-primary/20";

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-celebr8-primary/15 bg-celebr8-surface p-6 shadow-sm"
    >
      <h2 className="mb-1 text-lg font-semibold text-celebr8-dark">
        Campaign Brief
      </h2>
      <p className="mb-6 text-sm text-celebr8-muted">
        Define your audience and theme. Content is generated per platform with
        Celebr8.life brand guidelines.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Campaign Goal</span>
          <select
            value={campaignGoal}
            onChange={(e) => setCampaignGoal(e.target.value)}
            className={selectClass}
          >
            {CAMPAIGN_GOALS.map((goal) => (
              <option key={goal} value={goal}>
                {goal}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium">Target Audience</span>
          <select
            value={targetAudience}
            onChange={(e) => setTargetAudience(e.target.value)}
            className={selectClass}
          >
            {TARGET_AUDIENCES.map((audience) => (
              <option key={audience} value={audience}>
                {audience}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium">Content Theme</span>
          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            className={selectClass}
          >
            {CONTENT_THEMES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium">Tone</span>
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className={selectClass}
          >
            {TONE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">
            Posts per platform (1–10)
          </span>
          <input
            type="number"
            min={1}
            max={10}
            value={postsPerPlatform}
            onChange={(e) => setPostsPerPlatform(Number(e.target.value))}
            className={selectClass}
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">
            Optional Notes
          </span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="Seasonal context, specific messaging, partner names, etc."
            className={selectClass}
          />
        </label>
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="mt-6 w-full rounded-lg bg-celebr8-primary px-4 py-3 text-sm font-semibold text-white transition hover:bg-celebr8-dark disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isLoading ? "Generating campaign…" : "Generate Campaign Content"}
      </button>
    </form>
  );
}
