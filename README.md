# Celebr8.life — Social Content Platform

Internal tools for Celebr8.life social campaigns:

1. **Initiatives workflow** (`/initiatives`) — Slack/API intake → Hermes strategy & briefs → image-based slideshow MP4s → Zoho review → human approval → optional schedule
2. **Legacy copy generator** (`/social-generator`) — multi-platform caption packs via Hermes/Nous/DeepSeek

## Quick Start (mock mode)

```bash
npm install
cp .env.example .env.local
npm run db:up                 # Docker Postgres on localhost:5432
# Ensure DATABASE_URL is postgresql://celebr8:celebr8@localhost:5432/celebr8?schema=public
npx prisma migrate deploy
npm run seed:mothers-day   # optional
npm run dev                # terminal 1
npm run worker             # terminal 2
```

Open [http://localhost:3000/initiatives](http://localhost:3000/initiatives).

Keep `USE_MOCK_HERMES`, `USE_MOCK_IMAGE_PROVIDER`, `USE_MOCK_ZOHO`, `USE_MOCK_SLACK`, and `USE_FIXTURE_RENDERER` set to `true` for offline local runs.

Production on Vercel requires a hosted PostgreSQL database (Neon recommended). See [docs/DATABASE.md](docs/DATABASE.md).

## Documentation

- [AI content workflow](docs/AI_CONTENT_WORKFLOW.md) — architecture, Slack/Zoho setup, approval guarantees
- [Database (PostgreSQL)](docs/DATABASE.md) — local Docker + Vercel/Neon setup
- [Zoho setup](docs/ZOHO_SETUP.md) — CRM review module + OAuth
- [Implementation note](docs/IMPLEMENTATION_NOTE.md) — what existed vs what was extended

## Approval guarantee

`REQUIRE_HUMAN_APPROVAL` defaults to **true**. Newly generated AI content cannot be scheduled or published without a recorded approval for that exact content version. There is no auto-publish path.

## Hermes / LLM

Existing adapters in `lib/llm/` are reused for structured campaign planning (`lib/hermes/`). Prefer Nous Portal for JSON completions when the Hermes gateway is up.

## Tests

```bash
npm test
```
