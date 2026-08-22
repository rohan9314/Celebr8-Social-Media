"use client";

import { useMemo, useState } from "react";
import {
  CREATE_FORM_AUDIENCES,
  CREATE_FORM_GOALS,
  CREATE_FORM_PLATFORMS,
  CREATE_FORM_THEMES,
  CREATE_FORM_TONES,
  INITIATIVE_TYPE_PRESETS,
  buildCreatePayload,
  valuesFromPreset,
  type CreateInitiativeFormValues,
} from "@/lib/workflow/initiativeTemplates";
import type { WorkflowPlatform } from "@/lib/workflow/platforms";

interface CreateInitiativeFormProps {
  open: boolean;
  creating: boolean;
  onClose: () => void;
  onCreated: (initiativeId: string) => void;
  onError: (message: string) => void;
}

const selectClass =
  "w-full rounded-lg border border-celebr8-primary/20 bg-white px-3 py-2 text-sm text-celebr8-text focus:border-celebr8-primary focus:outline-none focus:ring-2 focus:ring-celebr8-primary/20";

export default function CreateInitiativeForm({
  open,
  creating,
  onClose,
  onCreated,
  onError,
}: CreateInitiativeFormProps) {
  const [values, setValues] = useState<CreateInitiativeFormValues>({
    presetId: INITIATIVE_TYPE_PRESETS[0].id,
    campaignGoal: INITIATIVE_TYPE_PRESETS[0].campaignGoal,
    targetAudience: INITIATIVE_TYPE_PRESETS[0].targetAudience,
    theme: INITIATIVE_TYPE_PRESETS[0].theme,
    tone: INITIATIVE_TYPE_PRESETS[0].tone,
    platforms: ["instagram", "facebook"],
    slideshowCount: 1,
    imagePostCount: 1,
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const busy = creating || submitting;
  const selectedPreset = useMemo(
    () => INITIATIVE_TYPE_PRESETS.find((p) => p.id === values.presetId),
    [values.presetId],
  );

  if (!open) return null;

  function update<K extends keyof CreateInitiativeFormValues>(
    key: K,
    value: CreateInitiativeFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function selectPreset(presetId: string) {
    setValues((prev) => ({
      ...prev,
      ...valuesFromPreset(presetId),
      presetId,
    }));
  }

  function togglePlatform(id: WorkflowPlatform) {
    setValues((prev) => {
      const has = prev.platforms.includes(id);
      if (has && prev.platforms.length === 1) return prev;
      return {
        ...prev,
        platforms: has
          ? prev.platforms.filter((p) => p !== id)
          : [...prev.platforms, id],
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setStatus("Creating initiative…");
    onError("");
    try {
      const payload = buildCreatePayload(values);
      setStatus("Creating initiative…");
      const res = await fetch("/api/initiatives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Create failed");

      const initiativeId = data.initiative.id as string;
      setStatus("Opening your campaign — media keeps generating…");
      // Generation continues in the background + on the initiative page.
      onCreated(initiativeId);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Create failed");
      setStatus(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-initiative-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-celebr8-primary/15 bg-celebr8-surface shadow-xl"
      >
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-celebr8-primary/10 bg-celebr8-surface px-6 py-4">
          <div>
            <h2
              id="create-initiative-title"
              className="text-lg font-semibold text-celebr8-dark"
            >
              New initiative
            </h2>
            <p className="mt-1 text-sm text-celebr8-muted">
              Pick a type, then we generate captions, images, and video automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded px-2 py-1 text-sm text-celebr8-muted hover:text-celebr8-dark"
          >
            Close
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6 px-6 py-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-celebr8-dark">
              Initiative type
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {INITIATIVE_TYPE_PRESETS.map((preset) => {
                const active = values.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectPreset(preset.id)}
                    className={`rounded-lg border px-3 py-3 text-left transition ${
                      active
                        ? "border-celebr8-primary bg-celebr8-primary/5"
                        : "border-celebr8-primary/15 hover:border-celebr8-primary/40"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-celebr8-dark">
                      {preset.label}
                    </span>
                    <span className="mt-1 block text-xs text-celebr8-muted">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>
            {selectedPreset && (
              <p className="mt-3 text-xs text-celebr8-muted">
                Primary message: {selectedPreset.primaryMessage}
              </p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Campaign goal</span>
              <select
                value={values.campaignGoal}
                onChange={(e) => update("campaignGoal", e.target.value)}
                className={selectClass}
              >
                {CREATE_FORM_GOALS.map((goal) => (
                  <option key={goal} value={goal}>
                    {goal}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-medium">Target audience</span>
              <select
                value={values.targetAudience}
                onChange={(e) => update("targetAudience", e.target.value)}
                className={selectClass}
              >
                {CREATE_FORM_AUDIENCES.map((audience) => (
                  <option key={audience} value={audience}>
                    {audience}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-medium">Content theme</span>
              <select
                value={values.theme}
                onChange={(e) => update("theme", e.target.value)}
                className={selectClass}
              >
                {CREATE_FORM_THEMES.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-sm font-medium">Tone</span>
              <select
                value={values.tone}
                onChange={(e) => update("tone", e.target.value)}
                className={selectClass}
              >
                {CREATE_FORM_TONES.map((tone) => (
                  <option key={tone} value={tone}>
                    {tone}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-celebr8-dark">
              Platforms
            </legend>
            <div className="flex flex-wrap gap-2">
              {CREATE_FORM_PLATFORMS.map((p) => {
                const active = values.platforms.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => togglePlatform(p.id)}
                    className={`rounded-md border px-3 py-1.5 text-sm ${
                      active
                        ? "border-celebr8-primary bg-celebr8-primary text-white"
                        : "border-celebr8-primary/20 text-celebr8-dark"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">
                Slideshow videos (images → MP4)
              </span>
              <input
                type="number"
                min={1}
                max={5}
                value={values.slideshowCount}
                onChange={(e) =>
                  update("slideshowCount", Number(e.target.value) || 1)
                }
                className={selectClass}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">
                Single image posts
              </span>
              <input
                type="number"
                min={0}
                max={6}
                value={values.imagePostCount}
                onChange={(e) =>
                  update("imagePostCount", Number(e.target.value) || 0)
                }
                className={selectClass}
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-sm font-medium">Optional notes</span>
            <textarea
              value={values.notes ?? ""}
              onChange={(e) => update("notes", e.target.value)}
              rows={3}
              placeholder="Seasonal context, partner names, must-include phrases…"
              className={selectClass}
            />
          </label>

          {status && (
            <p className="flex items-center gap-2 text-sm text-celebr8-dark">
              <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-celebr8-primary border-t-transparent" />
              {status}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-celebr8-primary/10 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-celebr8-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Generating…" : "Create & generate media"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
