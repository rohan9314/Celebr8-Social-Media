import Link from "next/link";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <div className="rounded-2xl border border-celebr8-primary/20 bg-celebr8-surface p-8 shadow-sm">
        <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-celebr8-primary">
          Celebr8.life Internal Tools
        </p>
        <h1 className="mb-4 text-3xl font-bold text-celebr8-dark">
          Preserve memories. Celebrate life.
        </h1>
        <p className="mb-8 text-celebr8-muted">
          Generate warm, platform-specific social media content for Celebr8.life
          campaigns — powered by Hermes Agent orchestration and DeepSeek reasoning.
        </p>
        <Link
          href="/initiatives"
          className="inline-flex items-center rounded-lg bg-celebr8-primary px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-celebr8-dark"
        >
          Open Initiatives Workflow →
        </Link>
        <Link
          href="/social-generator"
          className="ml-3 inline-flex items-center rounded-lg border border-celebr8-primary/30 px-5 py-2.5 text-sm font-semibold text-celebr8-dark"
        >
          Legacy copy generator
        </Link>
      </div>
    </div>
  );
}
