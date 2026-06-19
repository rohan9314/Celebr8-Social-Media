"use client";

import { useCallback, useState } from "react";
import GeneratedCampaignPreview from "@/components/GeneratedCampaignPreview";
import ProviderStatusBanner from "@/components/ProviderStatusBanner";
import SocialContentForm from "@/components/SocialContentForm";
import {
  CampaignInput,
  GeneratedCampaign,
} from "@/lib/types/socialContent";

export default function SocialGeneratorPage() {
  const [campaign, setCampaign] = useState<GeneratedCampaign | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const handleGenerate = useCallback(async (input: CampaignInput) => {
    setIsLoading(true);
    setError(null);
    setSaveMessage(null);

    try {
      const response = await fetch("/api/social/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Generation failed.");
      }

      setCampaign(data.campaign);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed.");
      setCampaign(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleExport = useCallback(() => {
    if (!campaign) return;

    const blob = new Blob([JSON.stringify(campaign, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `celebr8-campaign-${campaign.id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [campaign]);

  const handleSave = useCallback(async () => {
    if (!campaign) return;

    setIsSaving(true);
    setSaveMessage(null);

    try {
      const response = await fetch("/api/social/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(campaign),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Save failed.");
      }

      setSaveMessage(`Saved to ${data.path}`);
    } catch (err) {
      setSaveMessage(
        err instanceof Error ? err.message : "Failed to save campaign.",
      );
    } finally {
      setIsSaving(false);
    }
  }, [campaign]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-celebr8-dark sm:text-3xl">
          Social Content Generator
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-celebr8-muted">
          Create platform-specific Celebr8.life campaigns with Hermes Agent
          orchestration and DeepSeek reasoning. Preview, copy, and export content
          — no auto-posting yet.
        </p>
      </div>

      <ProviderStatusBanner />

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {isLoading && (
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-celebr8-primary/20 bg-celebr8-primary/5 px-4 py-3 text-sm text-celebr8-dark">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-celebr8-primary border-t-transparent" />
          Generating content across all platforms… This may take a minute.
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[380px_1fr]">
        <SocialContentForm onSubmit={handleGenerate} isLoading={isLoading} />
        <GeneratedCampaignPreview
          campaign={campaign}
          onExport={handleExport}
          onSave={handleSave}
          isSaving={isSaving}
          saveMessage={saveMessage}
        />
      </div>
    </div>
  );
}
