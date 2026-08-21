# Zoho review setup (temporary account → Celebr8/Steve)

Celebr8 uses **Zoho CRM** with a custom module for human review of generated social posts.

**Why CRM (not Zoho Social):** The previous codebase targeted Zoho Social, but live Social draft/approval APIs are account-specific and incomplete here. CRM custom modules give a portable, config-driven review record per post.

**Approval design:** One system only — a **Review Status** picklist (`Pending Review` / `Approved` / `Rejected`). We do **not** use Zoho’s native Approval Process (harder to port and sync via API across orgs).

Publishing stays gated: **Approved + `PUBLISHING_ENABLED=true`**. Keep `PUBLISHING_ENABLED=false` while testing.

---

## A. Create your temporary Zoho CRM account

1. Go to [https://www.zoho.com/crm/](https://www.zoho.com/crm/) and sign up (free trial is enough for custom modules on most trials).
2. Open **Zoho CRM** (not Projects, Creator, or Social).
3. Confirm you are in **your** organization (top-right account menu).

### Custom module

1. In CRM: **Setup** (gear) → **Customization** → **Modules and Fields**.
2. **New Module** (or “Create New Module”).
3. Display name: **Social Media Reviews**
4. After save, open the module and note the **API Name** (often `Social_Media_Reviews`). Put this in `ZOHO_CRM_MODULE_API_NAME`.

### Fields to create

| Display name | Type | Notes |
|---|---|---|
| Name | Single Line (often required primary) | We store Initiative Name here by default |
| Initiative ID | Single Line | Celebr8 initiative id |
| Post ID | Single Line | Celebr8 content brief id |
| Platform | Single Line or Picklist | e.g. instagram |
| Caption | Multi Line | Post copy |
| Media Type | Single Line or Picklist | still_image / carousel / slideshow_video |
| Media URL | URL or Single Line | Link to final asset (MP4 or image) |
| Review Status | Picklist | Values below |
| Reviewer Notes | Multi Line | Optional |
| Generation ID | Single Line | Optional (content version id) |

**Review Status picklist values (exact spelling recommended):**

- `Pending Review`
- `Approved`
- `Rejected`

Do **not** configure a native Zoho Approval Process for this module.

After creating fields, open each field’s properties and copy the **API Name** (not just the label). Put them in `ZOHO_CRM_FIELD_MAP` if they differ from defaults in `.env.example`.

---

## B. Zoho API Console (OAuth client)

1. Open [https://api-console.zoho.com/](https://api-console.zoho.com/) while logged into the **same** Zoho account.
2. **Add Client** → choose **Server-based Applications**.
3. Client name: e.g. `Celebr8 Review (temp)`.
4. Homepage URL: `https://celebr8-social-media.vercel.app`
5. Authorized Redirect URI (exact):

   `https://celebr8-social-media.vercel.app/api/zoho/callback`

6. Create the client → copy **Client ID** and **Client Secret**.
7. Scopes to authorize later (or set as `ZOHO_OAUTH_SCOPES`):

   `ZohoCRM.modules.ALL`

   (Refresh tokens come from `access_type=offline` on the auth URL; you do not need a special “offline” scope.)

Data center: if your account is not `.com`, set matching domains, e.g. EU:

- `ZOHO_ACCOUNTS_DOMAIN=https://accounts.zoho.eu`
- `ZOHO_API_DOMAIN=https://www.zohoapis.eu`

---

## C. Vercel environment variables

Set in the Vercel project for production:

| Variable | Who fills it |
|---|---|
| `ZOHO_PRODUCT=crm` | You |
| `USE_MOCK_ZOHO=false` | You (when ready for live) |
| `ZOHO_CLIENT_ID` | You (from API Console) |
| `ZOHO_CLIENT_SECRET` | You (from API Console) |
| `ZOHO_REDIRECT_URI=https://celebr8-social-media.vercel.app/api/zoho/callback` | You |
| `ZOHO_ACCOUNTS_DOMAIN` / `ZOHO_API_DOMAIN` | You (match DC) |
| `ZOHO_CRM_MODULE_API_NAME` | You (module API name) |
| `ZOHO_CRM_FIELD_MAP` | You if API names ≠ defaults |
| `ZOHO_CRM_STATUS_VALUES` | You if picklist labels ≠ defaults |
| `ZOHO_TOKEN_ENCRYPTION_KEY` | You (long random string) |
| `ZOHO_SUBMISSION_ENABLED=true` | You |
| `ZOHO_STATUS_SYNC_ENABLED=true` | You |
| `PUBLISHING_ENABLED=false` | Keep false |
| `REQUIRE_HUMAN_APPROVAL=true` | Keep true |
| `APP_BASE_URL=https://celebr8-social-media.vercel.app` | You |

**Created during OAuth (not pasted into Vercel by hand):** encrypted refresh/access tokens stored in the app database (`ZohoConnection`). Never put refresh tokens in git.

Redeploy after changing env vars.

---

## D. Connect OAuth

1. Log into Zoho as the user who should own the connection.
2. In a browser, open:

   `https://celebr8-social-media.vercel.app/api/zoho/connect`

3. Approve scopes → you should redirect to `/initiatives?zoho=connected`.
4. Check: `GET https://celebr8-social-media.vercel.app/api/zoho/status` → `status: "connected"`, `product: "crm"`.

---

## E. Live smoke test (your temporary CRM)

1. Create a test initiative (Slack `/new-initiative` or UI) that produces at least one post with final media.
2. Wait until media is ready (still / carousel / stitched MP4 for slideshow).
3. Confirm a **Social Media Reviews** record appears in Zoho with **Review Status = Pending Review**.
4. Open the **Media URL** — still → image; carousel → first image URL (order preserved in Celebr8 package); slideshow → **final MP4**.
5. In Zoho, set Review Status to **Approved** on one record.
6. Wait for cron (`/api/cron/process-jobs`, every ~2 min) or `POST /api/zoho/sync`.
7. In Celebr8, that post should show approved; publishing must still fail while `PUBLISHING_ENABLED=false`.
8. On another record, set **Rejected** → Celebr8 should mark rejected → never publish.

---

## F. Migrate to Steve / Celebr8 Zoho (config only)

No changes to Slack, Hermes, image generation, MP4 stitching, or publishing rules.

1. Learn Steve’s product/module/field API names (see checklist below).
2. Create or reuse an OAuth **Server-based** client in **Steve’s** Zoho org with the same redirect URI.
3. Update Vercel env: client id/secret, module API name, field map, status values, domains.
4. Disconnect old connection: `POST /api/zoho/status` (clears connection) or reconnect overwrites the slot.
5. While logged into **Steve’s** Zoho, open `/api/zoho/connect` again.
6. Create one test review record; approve/reject; confirm sync.
7. Disable/remove your temporary Zoho client when done.

---

## Information to get from Steve

- Which Zoho **product** Celebr8 uses (CRM vs Social vs other)
- Org / account you will use; who is admin
- Whether a content/social review **module already exists**
- That module’s **API name**
- Field **API names** for: initiative, post id, platform, caption, media type, media URL, review status, notes
- Picklist values for review status (or whether they want different labels)
- Who should approve content
- Confirm **status field** (recommended) vs native Approval Process
- Where media should live (Celebr8 URLs vs WorkDrive upload)
- Permission to create/reuse an OAuth client
- Who must click `/api/zoho/connect` (account that owns the refresh token)
- Any existing Zoho integration we must reuse instead of a new client
