"use client";

import { useEffect, useState } from "react";

interface ProviderStatus {
  activeProvider: string | null;
  hermes: {
    configured: boolean;
    reachable: boolean;
    url: string;
    model?: string;
    error?: string;
    setupHint?: string;
  };
  nous: {
    configured: boolean;
    model: string;
    role: string;
  };
  deepseek: {
    configured: boolean;
    role: string;
  };
}

export default function ProviderStatusBanner() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/social/status")
      .then((res) => res.json())
      .then(setStatus)
      .catch(() => setStatus(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="mb-6 rounded-lg border border-celebr8-primary/15 bg-celebr8-surface px-4 py-3 text-sm text-celebr8-muted">
        Checking provider status…
      </div>
    );
  }

  if (!status) return null;

  const hermesReady = status.hermes.configured && status.hermes.reachable;
  const nousReady = status.nous?.configured ?? false;
  const canGenerate = nousReady || status.deepseek.configured || hermesReady;

  return (
    <div className="mb-6 rounded-lg border border-celebr8-primary/15 bg-celebr8-surface p-4">
      <h2 className="mb-3 text-sm font-semibold text-celebr8-dark">
        Provider Status
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatusPill
          label="Nous Portal"
          ok={nousReady}
          detail={
            nousReady
              ? `Configured · ${status.nous.model}`
              : "Set NOUS_API_KEY in .env.local (sk-nous-... from ~/.hermes/.env)"
          }
        />
        <StatusPill
          label="Hermes Gateway"
          ok={hermesReady}
          detail={
            hermesReady
              ? `Connected · ${status.hermes.model ?? "hermes-agent"} · ${status.hermes.url}`
              : status.hermes.error ?? "Optional — run `hermes gateway` for agent status"
          }
        />
        <StatusPill
          label="DeepSeek (fallback)"
          ok={status.deepseek.configured}
          detail={
            status.deepseek.configured
              ? "API key set in .env.local"
              : "Optional direct fallback"
          }
        />
      </div>

      {!canGenerate && (
        <details className="mt-3 text-xs text-celebr8-muted">
          <summary className="cursor-pointer font-medium text-celebr8-dark">
            Hermes setup instructions
          </summary>
          <ol className="mt-2 list-inside list-decimal space-y-1 pl-1">
            <li>
              Install:{" "}
              <code className="rounded bg-celebr8-bg px-1">
                curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
              </code>
            </li>
            <li>Reload shell, then run <code className="rounded bg-celebr8-bg px-1">hermes setup</code></li>
            <li>Choose Quick Setup → provider: DeepSeek → base URL: https://api.deepseek.com → model: deepseek-v4-pro</li>
            <li>
              Enable API server in <code className="rounded bg-celebr8-bg px-1">~/.hermes/.env</code>:{" "}
              <code className="rounded bg-celebr8-bg px-1">API_SERVER_ENABLED=true</code>
            </li>
            <li>
              Set matching keys in <code className="rounded bg-celebr8-bg px-1">.env.local</code>:{" "}
              <code className="rounded bg-celebr8-bg px-1">HERMES_API_KEY</code> = your{" "}
              <code className="rounded bg-celebr8-bg px-1">API_SERVER_KEY</code>
            </li>
            <li>Start gateway: <code className="rounded bg-celebr8-bg px-1">hermes gateway</code></li>
          </ol>
        </details>
      )}

      {canGenerate && (
        <p className="mt-3 text-xs text-celebr8-muted">
          Active provider:{" "}
          <strong className="text-celebr8-dark">
            {status.activeProvider ?? "unknown"}
          </strong>
          {nousReady
            ? " — structured JSON via Nous Portal inference (DeepSeek v4 Pro)."
            : hermesReady
              ? " — Hermes agent (may need NOUS_API_KEY for reliable JSON)."
              : ""}
        </p>
      )}
    </div>
  );
}

function StatusPill({
  label,
  ok,
  detail,
}: {
  label: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-celebr8-bg px-3 py-2">
      <span
        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ok ? "bg-celebr8-primary" : "bg-celebr8-gold"}`}
        aria-hidden
      />
      <div>
        <p className="text-sm font-medium text-celebr8-dark">{label}</p>
        <p className="text-xs text-celebr8-muted">{detail}</p>
      </div>
    </div>
  );
}
