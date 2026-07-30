# Celebr8.life AI Social Content Workflow — Implementation Note

## Existing architecture (discovered)

| Layer | Reality |
|-------|---------|
| Frontend | Next.js 15 App Router, React 19, Tailwind 4, no component library |
| Backend | Next.js route handlers under `app/api/` |
| Persistence | Local JSON files in `data/generated-campaigns/` (no DB/ORM) |
| Auth | None |
| LLM | `lib/llm/*` adapters: Hermes gateway, Nous Portal, DeepSeek, OpenAI |
| Social gen | Text-only campaigns via `lib/socialContentGenerator.ts` |
| Slack / Zoho | Not present |
| Media / video | Not present (suggestedVisual is prose only) |
| Jobs | None — generation runs synchronously in the request |
| Tests | None |

## Extension strategy

- Keep existing `/social-generator` and LLM adapters.
- Add **Prisma + SQLite** for durable workflow state.
- Add a **file-backed job queue** + `npm run worker` (no Redis required for local/prod-lite).
- Add Slack signature-verified intake, Zoho OAuth + capability-aware review modes, slideshow pipeline (sharp + ffmpeg).
- Default `REQUIRE_HUMAN_APPROVAL=true`; no auto-publish path.
- Local/dev uses mock Hermes structured output, mock images, mock Zoho, and fixture renders when flags disable real providers.
