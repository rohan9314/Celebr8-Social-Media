# Celebr8.life AI Social Content Workflow

## Architecture overview

```mermaid
sequenceDiagram
    participant S as Steve in Slack
    participant A as Celebr8 API
    participant H as Hermes
    participant Q as Job Queue
    participant I as Image Provider
    participant R as Renderer
    participant Z as Zoho Social
    participant P as Social Network

    S->>A: Submit initiative
    A->>Q: Queue campaign planning
    Q->>H: Generate strategy and briefs
    H-->>Q: Structured campaign content
    Q->>I: Generate slide images
    I-->>Q: Generated assets
    Q->>R: Compose and render slideshow
    R-->>Q: MP4 and thumbnail
    Q->>Z: Submit draft for review
    Z-->>S: Review available
    S->>Z: Approve or request changes

    alt Changes requested
        Z->>A: Revision status
        A->>Q: Regenerate affected content
        Q->>I: Regenerate selected slide
        Q->>R: Render new version
        Q->>Z: Resubmit new version
    else Approved
        Z->>A: Approval status
        A->>A: Record approval event
        A->>A: Run approval guard
        A->>Z: Schedule approved version
        Z->>P: Publish at scheduled time
    end
```

## Local setup

```bash
npm install
cp .env.example .env.local
# Ensure DATABASE_URL is also in .env for Prisma:
echo 'DATABASE_URL="file:./prisma/dev.db"' > .env

npx prisma migrate dev
npm run seed:mothers-day   # optional sample
npm run dev                # terminal 1
npm run worker             # terminal 2
```

Open http://localhost:3000/initiatives

For fully offline local runs, keep mock flags enabled (defaults in `.env.example`).

## Required environment variables

See `.env.example`. Critical flags:

- `REQUIRE_HUMAN_APPROVAL=true` (default) — never disable in production
- `PUBLISHING_ENABLED=false` until approvals are verified
- `USE_MOCK_*` for local development without Slack/Zoho/OpenAI image spend

## Slack app setup

1. Create a Slack app with Bot Token + Signing Secret.
2. Slash command: `/celebr8-initiative` → `https://<host>/api/slack/commands`
3. Interactivity Request URL → `https://<host>/api/slack/interactions`
4. Global shortcut callback id: `celebr8_create_initiative`
5. Set:
   - `SLACK_BOT_TOKEN`
   - `SLACK_SIGNING_SECRET`
   - `CELEBR8_SLACK_INITIATIVE_CREATOR_USER_IDS`
   - `CELEBR8_SLACK_APPROVER_USER_IDS`
   - `CELEBR8_SLACK_STATUS_CHANNEL_ID`

Unauthorized Slack users are rejected on modal submit.

## Zoho OAuth setup

1. Create a Zoho API client; set redirect URI to `/api/zoho/callback`.
2. Configure region domains (`ZOHO_ACCOUNTS_DOMAIN`, `ZOHO_API_DOMAIN`).
3. Visit `/api/zoho/connect` while logged into the admin session path you use.
4. Choose `ZOHO_REVIEW_MODE`:
   - Preferred: `native_zoho_approval` (only when capability discovery confirms support)
   - Default fallback: `zoho_draft_with_internal_approval`

**Known limitation:** Zoho Social approval/draft endpoints vary by plan and region. This codebase does **not** invent undocumented endpoints. Live mode stores review packages + portal links and records approvals via Celebr8 and/or synchronized decisions. Mock Zoho covers local E2E.

## Image generation

- `IMAGE_GENERATION_PROVIDER=mock|openai`
- OpenAI requires `OPENAI_API_KEY` (+ optional `OPENAI_IMAGE_MODEL`)
- Overlays/logos are applied by `lib/media/composeSlide.ts` (sharp), never by the image model

## Rendering

- Prefer system `ffmpeg` on PATH for real MP4s
- `USE_FIXTURE_RENDERER=true` falls back safely for CI/local without ffmpeg
- Renderer uses `spawn` argv arrays (no shell string concatenation)

## Workers

```bash
npm run worker        # long-running
npm run worker:once   # single claim
# or POST /api/workflow/health to process one job (dev)
```

## Migrations

```bash
npx prisma migrate dev
npx prisma generate
```

## Testing

```bash
npm test
```

Covers Hermes schema guards, media mock/compose, and an end-to-end mock pipeline including slide revision, approval guard, and scheduling.

## Approval and publishing guarantees

- `assertContentVersionPublishable` must pass before schedule/publish
- Approvals are version-specific; material revisions stale prior approvals
- `PUBLISHING_ENABLED` defaults false
- No code path auto-publishes newly generated AI content

## Regenerating one slide

`POST /api/content/:id` with:

```json
{
  "action": "request-revision",
  "type": "regenerate_slide",
  "targetSlideId": "...",
  "instruction": "Make slide 2 more hopeful"
}
```

Only the targeted slide is regenerated; a new `ContentVersion` is created and resubmitted.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Prisma adapter error | Ensure `@prisma/adapter-better-sqlite3` + `DATABASE_URL` |
| Jobs stuck | Run `npm run worker` |
| Invalid Slack signature | Check `SLACK_SIGNING_SECRET` and raw body |
| Cannot schedule | Approve exact current version; enable `PUBLISHING_ENABLED` |
| No ffmpeg | Set `USE_FIXTURE_RENDERER=true` |
