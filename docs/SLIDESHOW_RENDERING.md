# Conditional media routing & slideshow rendering

## Why FFmpeg stitches slideshows

Hermes / OpenAI / DeepSeek produce **concepts, captions, and still images**.
They do **not** assemble binary video. Celebr8 stitches existing stills into an
H.264 MP4 with the deterministic FFmpeg renderer (`lib/media/renderSlideshow.ts`
behind `SlideshowRenderer` in `lib/media/slideshowRenderer.ts`).

Generative text-to-video is intentionally **off** by default
(`AI_VIDEO_GENERATION_ENABLED=false`).

## Required medium routing

Every content brief has `requiredMedium`:

| Medium | Behavior |
|--------|----------|
| `still_image` | Keep one composed still. **No MP4.** |
| `carousel` | Keep ordered stills. **No MP4** unless `convertCarouselToVideo=true`. |
| `slideshow_video` | Reuse existing images → render plan → FFmpeg MP4 + thumbnail. |
| `text_only` | No visual media. |

Central entry point: `prepareContentMedia()` in `lib/media/prepareContentMedia.ts`.

```mermaid
flowchart TD
    A[Hermes content output] --> B{Required medium}

    B -->|Still image| C[Validate and compose image]
    B -->|Carousel| D[Validate ordered images]
    B -->|Slideshow video| E[Create render plan]
    B -->|Text only| F[Prepare text draft]

    E --> G[Normalize images]
    G --> H[Compose overlays]
    H --> I[FFmpeg renderer]
    I --> J[Validate MP4]
    J --> K[Create thumbnail]

    C --> L[Zoho review]
    D --> L
    K --> L
    F --> L

    L --> M{Steve decision}
    M -->|Changes requested| N[Create new version]
    N --> B
    M -->|Approved| O[Eligible for scheduling]
```

## Render plans

`RENDER_PLAN_PROVIDER=deterministic|openai|deepseek` (default **deterministic**).

OpenAI/DeepSeek may only emit a structured plan. Timing is recalculated in app
code. On LLM failure the system falls back to deterministic planning.

## Local setup

```bash
# FFmpeg required for real MP4s (fixture mode available for tests)
brew install ffmpeg   # macOS

# .env.local
SLIDESHOW_RENDERING_ENABLED=true
SLIDESHOW_RENDERER=ffmpeg
USE_FIXTURE_RENDERER=false
RENDER_PLAN_PROVIDER=deterministic
AI_VIDEO_GENERATION_ENABLED=false
```

```bash
npm run worker
npm run dev -- -p 3001
```

## API

- `GET /api/content/:id/media` or `/media-status` — medium + assets + render status
- `POST /api/content/:id/prepare-media`
- `POST /api/content/:id/render-slideshow` — rejected when medium is not video (`CONTENT_MEDIUM_NOT_VIDEO`)
- `POST /api/content/:id/retry-render`
- `GET|PATCH /api/content/:id/render-plan`
- `POST /api/content/:id/submit-to-zoho`

Also supported via `POST /api/content/:id/media` with `{ "action": "..." }`.

## Zoho & approval

Rendering success ≠ approval. Media is submitted for Zoho/internal review.
Publishing still requires human approval (`REQUIRE_HUMAN_APPROVAL=true`).

## Troubleshooting

| Symptom | Check |
|---------|--------|
| Still became a video | `requiredMedium` / `contentType` — should be `still_image` / `single_image` |
| No MP4 for slideshow | Worker running? `SLIDESHOW_RENDERING_ENABLED`? `ffmpeg -version`? |
| Fixture placeholder | Set `USE_FIXTURE_RENDERER=false` and install FFmpeg |
| Duplicate videos | Idempotent `renderKey = contentId:planHash` |

## Tests

```bash
npm test
```
