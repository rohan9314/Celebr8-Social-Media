# Celebr8.life — Social Content Generator

Internal dashboard for generating Celebr8.life social media campaigns across Instagram, Facebook, LinkedIn, TikTok, YouTube Shorts, Pinterest, blog, and email.

## Quick Start

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000/social-generator](http://localhost:3000/social-generator).

## Hermes Agent Integration (Recommended)

Hermes orchestrates content generation. DeepSeek is configured **inside Hermes** via `hermes setup` — you do not need `DEEPSEEK_API_KEY` in `.env.local` when using Hermes.

### 1. Install Hermes

```bash
curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
```

Reload your shell after install.

### 2. Configure Hermes with DeepSeek

```bash
hermes setup
```

- Choose **Quick Setup**
- Model provider: **DeepSeek**
- Enter your **DeepSeek API Key**
- Base URL: `https://api.deepseek.com`
- Model: **deepseek-v4-pro**
- Complete remaining options

### 3. Enable the API server

Add to `~/.hermes/.env`:

```bash
API_SERVER_ENABLED=true
API_SERVER_KEY=change-me-local-dev
```

### 4. Connect Celebr8.life

In `.env.local`:

```bash
LLM_PROVIDER=hermes
HERMES_API_URL=http://127.0.0.1:8642/v1
HERMES_API_KEY=change-me-local-dev   # must match API_SERVER_KEY
HERMES_MODEL=hermes-agent
```

### 5. Start the gateway

```bash
hermes gateway
```

You should see: `[API Server] API server listening on http://127.0.0.1:8642`

The dashboard shows a **Provider Status** banner — green when Hermes is connected.

## DeepSeek Direct Fallback

If Hermes gateway is not running, set `DEEPSEEK_API_KEY` in `.env.local` for direct API access:

```bash
DEEPSEEK_API_KEY=your-key
DEEPSEEK_MODEL=deepseek-v4-pro
```

## Architecture

| Layer | Role |
|-------|------|
| **Hermes Agent** | Orchestrates generation, learning loop, skills |
| **DeepSeek (via Hermes setup)** | Reasoning model backend inside Hermes |
| **DeepSeek (direct)** | Fallback when gateway unavailable |

Project context for Hermes is in `.hermes.md` (auto-injected into Hermes sessions).

## Project Structure

```
lib/
  socialContentGenerator.ts
  llm/hermesAdapter.ts         # Hermes OpenAI-compatible client
  llm/hermesHealth.ts          # Gateway health checks
  llm/deepseekAdapter.ts       # Direct DeepSeek fallback
  prompts/
app/
  social-generator/page.tsx
  api/social/generate/route.ts
  api/social/status/route.ts   # Provider health endpoint
components/
  ProviderStatusBanner.tsx
data/generated-campaigns/
.hermes.md                     # Hermes project context
```

Not included yet: auto-posting, Zoho, paid ads, authentication.
