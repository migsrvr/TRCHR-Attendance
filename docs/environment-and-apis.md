# Environment Variables & External APIs Guide

This guide documents every environment variable in `.env` / `.env.local`, **which values you generate yourself** vs **where to obtain external service credentials**, and how `.env` and `.env.local` work on localhost and in production.

---

## 1. `.env` vs `.env.local` (Where to Put Them)

Both files live in the **repository root** (next to `package.json`) and are gitignored in `.gitignore`.

| File | Loaded by Next.js (`dev`, `build`, `start`) | Loaded by Prisma CLI (`migrate deploy`, `studio`) | Recommended Use |
| --- | --- | --- | --- |
| `.env` | Yes | **Yes** | **Primary file** for `DATABASE_URL`, secrets, SMTP, Jev, and seed vars |
| `.env.local` | Yes (overrides `.env`) | **No** | Optional localhost-only overrides (e.g. `USE_MOCK_APIS="1"`), never rely on it alone for `DATABASE_URL` |

> **Note for `prisma/seed.ts` and `npm run worker`:**  
> Pass `--env-file=.env` when running standalone Node scripts with `.env` (for example: `npx tsx --env-file=.env prisma/seed.ts` and `node --env-file=.env` / `npx tsx --env-file=.env src/worker/index.ts`).

---

## 2. Keys You Generate Yourself (Already Populated in `.env`)

These secrets do **not** come from any external provider — they are generated locally with a cryptographically secure random generator (`secrets.token_urlsafe(32)` or `crypto.randomBytes(32).toString("base64url")`):

| Variable | Purpose | Requirement |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | Signs and verifies Better Auth session cookies and tokens | At least 32 random characters; never commit or reuse across environments |
| `QR_SIGNING_KEYS_JSON` | HS256 keyring mapping key ID (`kid`, e.g. `"k1"`) to signing secret for printed office QR posters | Valid JSON object; every secret must be ≥ 16 chars (32+ recommended). To rotate signing keys without breaking current posters immediately, add `"k2"` and set `QR_ACTIVE_KID="k2"`, then remove `"k1"` after rotating posters. |
| `QR_ACTIVE_KID` | Active key ID from `QR_SIGNING_KEYS_JSON` used when signing new/rotated QR posters | Must match a key in `QR_SIGNING_KEYS_JSON` (default `"k1"`) |
| `QR_ISSUER` / `QR_AUDIENCE` | Claims embedded in printed QR JWTs | Keep `"trchr:office"` and `"trchr:attendance"` |
| `CRON_SECRET` | Protects `/api/v1/cron/worker` (daily cleanup, photo deletion, waiting advisory readings) | At least 16 random characters |
| `BOOTSTRAP_HR_PASSWORD` | Password created for the first HR admin account during `prisma/seed.ts` | At least 10 characters; you can change it before seeding or change it after signing in |

To regenerate fresh keys anytime:
```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

---

## 3. External Services & Where to Get Them

### A. PostgreSQL 16+ Database (`DATABASE_URL`, `TEST_DATABASE_URL`) — **Required for Live Mode**
The database must run **PostgreSQL 16+** and allow `CREATE EXTENSION IF NOT EXISTS "btree_gist";` (used by `prisma/migrations/0001_init_constraints/migration.sql` to prevent overlapping attendance sessions).

`DIRECT_URL` is also required: Prisma uses it for migrations. Locally it can equal `DATABASE_URL`; on Neon use the direct (non `-pooler`) URL for it and the pooled URL for `DATABASE_URL`.

`TEST_DATABASE_URL` must be a **throwaway** database. The integration tests leave rows behind and run the photo purge across the whole database. See "Database tests" below.

Production uses **Neon** (with the app on Vercel). Supabase, Render and Railway are not used; they are listed only as other options.

Where to get one:
1. **Neon (Free tier, used in production):** <https://neon.tech> → Create Project (Postgres 16+) → Copy the **Connection String** (use the pooled/direct URL with `?sslmode=require`).
2. **Supabase (Free tier, not used):** <https://supabase.com> → New Project → **Settings → Database → Connection string (URI)** (port `5432` direct connection is best for `prisma migrate deploy`).
3. **Render / Railway (not used):** <https://render.com> or <https://railway.app> → Add PostgreSQL → Copy the external/internal `DATABASE_URL`.
4. **Local Windows PostgreSQL:** Install via `winget install PostgreSQL.PostgreSQL.16` or <https://www.postgresql.org/download/windows/>, create database `trchr_dev` (and `trchr_test` for integration tests), and set:
   ```env
   DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/trchr_dev?schema=public"
   TEST_DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/trchr_test?schema=public"
   ```

---

### B. SMTP Email (`SMTP_*`): optional on localhost, required in production
Invite links, password resets and HR correction requests are sent over SMTP by `src/lib/mail` (`nodemailer`). In production, a missing `SMTP_HOST` is an error and HR is told the email was not sent.

- **For localhost testing without an email server:** Leave `SMTP_HOST=""`. Emails automatically print in your `npm run dev` terminal (including the full `/set-password?token=...` link so you can copy and test onboarding directly).
- **For real email delivery (QA / Production):**
  - **Gmail (free personal/workspace testing):** Enable 2-Step Verification on Google Account → **Security → App passwords** → generate a 16-char App Password → set:
    - `SMTP_HOST="smtp.gmail.com"`
    - `SMTP_PORT="587"`
    - `SMTP_SECURITY="starttls"`
    - `SMTP_USER="your.address@gmail.com"`
    - `SMTP_PASS="your-16-char-app-password"`
    - `SMTP_FROM="Top Realty Attendance <your.address@gmail.com>"`
  - **Mailtrap (safe QA sandbox inbox):** <https://mailtrap.io> → Email Testing → SMTP Settings (`sandbox.smtp.mailtrap.io`, port `2525` or `587`).
  - **Brevo / Zoho / Company Mail:** Use your provider's SMTP host, port (`587` `starttls` or `465` `ssl`), username, and SMTP key/password.

---

### C. TypeSafe Jev API (`TYPESAFE_JEV_API_KEY`): optional
Gives HR an advisory reading of a correction request. It runs right after the request is sent, with `npm run worker` or the daily cron as backup. Jev **never** approves, rejects, or changes attendance records.

- **Localhost / QA without a Jev key:** Leave `TYPESAFE_JEV_API_KEY=""` and `JEV_MODE="auto"` (or `"stub"`). The worker automatically uses its deterministic local stub evaluator (`jev-1.13.0-stub`) with zero external API calls.
- **Live Jev API:** Obtain an API key from your TypeSafe account (<https://api.typesafe.ai>) and set `TYPESAFE_JEV_API_KEY="your-key"` with `JEV_MODE="auto"`.

---

### D. Office Coordinates & Bootstrap HR (`BOOTSTRAP_*`)
Used **only once** by `prisma/seed.ts` (later editable in the HR UI at `/hr/setup`):
- **`BOOTSTRAP_OFFICE_LAT` / `BOOTSTRAP_OFFICE_LNG`:** Open Google Maps, right-click your Top Realty office entrance, and click the coordinates (e.g. `14.554729, 121.024445`) to copy them.
- **`BOOTSTRAP_OFFICE_TZ`:** IANA timezone name (default `"Asia/Manila"`).
- **`BOOTSTRAP_OFFICE_RADIUS_METERS` / `BOOTSTRAP_OFFICE_MAX_ACCURACY_METERS`:** Keep `maxAccuracy < radius` (default `60` m radius, `25` m max GPS accuracy).
- **`BOOTSTRAP_HR_EMAIL` / `BOOTSTRAP_HR_NAME` / `BOOTSTRAP_HR_PASSWORD`:** Initial HR admin login created by the seed script.

---

## 4. Other settings

| Variable | Purpose |
| --- | --- |
| `APP_ORIGIN` | Site URL used in emailed links; keep it equal to `BETTER_AUTH_URL` |
| `PHOTO_RETENTION_DAYS` | Days to keep scan photos (default `90`; use `60` on the free database). An invalid value deletes nothing and logs a warning |
| `BACKUP_DATABASE_URL` | Direct database URL, set only in the window that runs `scripts/backup-db.ps1` |
| `USE_MOCK_APIS` | `1` shows sample data in development. Ignored in production |

## 5. Database tests

Use a new PowerShell window so these values cannot reach your normal database later:

```powershell
$env:DATABASE_URL = "postgresql://...throwaway..."
$env:DIRECT_URL = $env:DATABASE_URL
$env:TEST_DATABASE_URL = $env:DATABASE_URL
npm run prisma:deploy
npm run test:integration
```

## 6. Quick Localhost Startup Checklist (Once `DATABASE_URL` Is Set)

```powershell
# 1. Apply PostgreSQL migrations (schema + btree_gist constraints)
npx prisma migrate deploy

# 2. Seed initial HR admin, office, policy v1, departments, and monthly IN/OUT QR checkpoints
npx tsx --env-file=.env prisma/seed.ts

# 3. Start web app (Terminal 1) and background Jev worker (Terminal 2)
npm run dev
npx tsx --env-file=.env src/worker/index.ts
```

Then open:
- `http://localhost:3000/api/v1/health/ready` → should return `"status": "ready"` with `database`, `schema`, `authSecret` and `qrKeys` all `true`. Anything not ok has a short reason under `problems` (see `docs/vercel-deployment.md`).
- `http://localhost:3000` → redirects to `/sign-in` where you can sign in with `BOOTSTRAP_HR_EMAIL` and `BOOTSTRAP_HR_PASSWORD`.
