# Database setup (PostgreSQL)

Celebr8 persists initiatives, the job queue, Zoho OAuth tokens (`ZohoConnection`),
review packages, and approvals in **PostgreSQL**.

SQLite (`file:./prisma/dev.db`) is **not** supported on Vercel (ephemeral filesystem;
native `better-sqlite3` is also a poor fit for serverless). Your old local
`prisma/dev.db` file was **not deleted** — it is simply unused after this change.

## Local development

```bash
npm run db:up
# .env.local:
# DATABASE_URL="postgresql://celebr8:celebr8@localhost:5432/celebr8?schema=public"
npx prisma migrate deploy
npx prisma generate
```

## Production on Vercel (Neon — beginner steps)

### 1. Create a Neon database

1. Open [https://console.neon.tech](https://console.neon.tech) and sign up / log in.
2. **Create a project** (any name, e.g. `celebr8-prod`). Region close to your Vercel region is fine.
3. After creation, open **Connection details**.
4. Copy two URLs if Neon shows both:
   - **Pooled** connection string (often has `-pooler` in the host) → this is `DATABASE_URL`
   - **Direct** connection string (no pooler) → this is `DIRECT_URL`

Both look like:

`postgresql://USER:PASSWORD@HOST/neondb?sslmode=require`

### 2. Set Vercel environment variables

In Vercel → Project → **Settings** → **Environment Variables** (Production):

| Name | Value |
|---|---|
| `DATABASE_URL` | Neon **pooled** connection string |
| `DIRECT_URL` | Neon **direct** connection string (same as DATABASE_URL if you only have one) |

Remove or replace any old `DATABASE_URL=file:…` value.

### 3. Apply migrations (from your laptop)

```bash
export DATABASE_URL='postgresql://…pooled…'
export DIRECT_URL='postgresql://…direct…'   # or same as DATABASE_URL
npx prisma migrate deploy
```

You should see `20260821120000_init_postgres` applied.

### 4. Redeploy

Redeploy the Vercel project so the new code + env vars are live.

### 5. Verify

1. Open `https://celebr8-social-media.vercel.app/api/zoho/status` — should return JSON (not 500).
2. Open `https://celebr8-social-media.vercel.app/api/zoho/connect` — should **redirect** to Zoho (not 500).

## Alternative: Vercel Postgres

Vercel → Storage → Create Database → Postgres also works. Use the provided
`POSTGRES_URL` / `DATABASE_URL` values the same way, then run `npx prisma migrate deploy`.
