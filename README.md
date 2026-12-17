# TRCHR — Top Realty Intern Attendance System

Mobile-first QR attendance tracking, geofence + dual-frame camera presence verification, deterministic OJT/internship hour calculation, and HR review workflows built with **Next.js 16 (App Router)**, **PostgreSQL 16+ (Prisma + `btree_gist`)**, and **Better Auth**.

---

## Key Features

### Intern Mobile Web App (`/scan`, `/dashboard`, `/history`, `/corrections`)
- **In-App QR Scanner + Dual-Frame Photo Verification:**
  - Scans signed `trchr1.` HS256 office QR posters (non-URL payload so native iOS/Android cameras and Google Lens cannot open them outside the app).
  - Captures a rear-camera frame of the wall poster, asks for a watermarked front-camera selfie, then checks a fresh GPS fix against the office geofence. No selfie means nothing is saved.
  - Idempotent scan submission (`ScanReceipt`) with lost-response receipt recovery (`unconfirmed` state never double-submits).
- **Attendance Dashboard & History:** Live session timeline, credited vs. required internship hours, workday pace, and monthly breakdown.
- **Correction Requests:** Immutable correction proposals with clarification replies and atomic supersession (`?replace=`).

### HR & IT Desktop Console (`/hr`, `/hr/interns`, `/hr/attendance`, `/hr/reviews`, `/hr/reports`, `/hr/setup`, `/hr/audit`)
- **Role-Based Access (HR & IT):** Central permission map (`src/lib/auth/permissions.ts`). **HR** reviews corrections, manages interns and internships, configures office setup, and views scan photos. **IT** reads every HR page, report, export, and the audit log, and manages intern, HR, and IT accounts, without viewing scan photos or editing setup/corrections.
- **Daily Overview & Attendance Records:** Live in-office status, daily timelines, session detail drawer with **scan photo thumbnails (HR only, not IT), Live photo checked badges, geofence distances, Office Wi-Fi allowlist flags (`Not on office Wi-Fi`), buddy-punching / GPS anomaly warnings, and one-click `Mark checked`**.
- **Correction Reviews & Advisory Jev Worker:** Version-fenced HR decisions (`APPROVE`, `REJECT`, `NEEDS_INFO`) with immutable `AttendanceRevision` tracking and optional advisory **Suggested category** readings from TypeSafe Jev (or local deterministic stub).
- **Monthly Printable QR Checkpoints & Office Wi-Fi:** 30-day default expiry, 7-day expiring-soon callouts, single or bulk rotation (**Rotate all**), permanent revocation, single & multi-page **Print all active posters** (`/hr/setup/qr/print-all`), SVG download, and optional Office Wi-Fi IP allowlist with **Add this network**.
- **Scheduled Policy Versions & Holiday Calendar:** Draft/publish versioned attendance policies (schedule window, break deduction, daily cap, rounding) that take effect automatically on their scheduled start date via a single canonical calculation engine (`src/domain/calculation/engine.ts`), plus an office-scoped **Holiday Calendar** (`/hr/setup/holidays`) with Regular, Special non-working, and Office closure types, one-click Philippine nationwide holiday presets, and workday/pace/History/DTR integration.
- **DTR Reports:** `REPEATABLE READ` DTR previews (`This month so far`, `Whole month`, `Last month`, `Custom`) with holiday rows and RFC 4180 CSV exports.
- **Account & Staff Team Management:** Provision interns, HR, and IT users with single-use hashed password-setup links, password reset links, name and email correction, session revocation, account disable/reactivate, permanent **Delete intern** (with confirmation and audit summary), and plain-English audit trail CSV export.
- **Privacy:** Public `/privacy` notice accepted at intern setup; scan photos are deleted after `PHOTO_RETENTION_DAYS` (default 90; 60 on the free pilot).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router, React 19, TypeScript) |
| Styling | Tailwind CSS 3, Lucide Icons |
| Auth | Better Auth (`prismaAdapter`, UUIDs, live DB session/status checks) |
| Database | PostgreSQL 16+ (`btree_gist` exclusion constraints) + Prisma 6 |
| QR & Camera | `zxing-wasm` (primary rear-camera decoder, with `@zxing/browser` fallback and poster SVG writer) + HTML5 Canvas JPEG/SHA-256 capture + `jose` HS256 |
| Email | Pure Node.js SMTP via `nodemailer` (console preview fallback in local dev) |
| Testing | Vitest (unit & SSR component tests) + Playwright Chromium (mobile & desktop E2E) |
| Hosting | Vercel Serverless (`cle1` / `us-east-2`, Cron worker) + Neon PostgreSQL |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 20+** (CI uses Node 24)
- **PostgreSQL 16+** with permission to enable `btree_gist` (e.g. [Neon](https://neon.tech) or local PostgreSQL)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and populate `DATABASE_URL`, `DIRECT_URL`, `BETTER_AUTH_SECRET`, `QR_SIGNING_KEYS_JSON`, and `BOOTSTRAP_*` values. See [docs/environment-and-apis.md](./docs/environment-and-apis.md) for how to generate secrets and where to obtain external credentials.

> **UI Fixture Mode (No DB Required):** Leaving `DATABASE_URL` unset in local dev (or setting `USE_MOCK_APIS="1"`) automatically enables fixture mode with a dismissible developer banner so you can preview all screens immediately.

### 3. Apply Migrations & Seed Initial HR Account
```bash
npx prisma migrate deploy
npx tsx --env-file=.env prisma/seed.ts
```

### 4. Run the App (and Optional Background Worker)
```bash
# Terminal 1 — Next.js dev server
npm run dev

# Terminal 2 — Background Jev advisory & retention cleanup worker (optional locally)
npx tsx --env-file=.env src/worker/index.ts
```

Open:
- `http://localhost:3000/api/v1/health/ready` — verifies database connectivity and server config.
- `http://localhost:3000/sign-in` — sign in with your seeded `BOOTSTRAP_HR_EMAIL` and `BOOTSTRAP_HR_PASSWORD`.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server (`http://localhost:3000`) |
| `npm run dev:phone` | Start HTTPS dev server on `0.0.0.0` for testing camera/GPS on physical phones |
| `npm run build` | Build production Next.js bundle |
| `npm run typecheck` | Run TypeScript strict type-checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint (`eslint .`, config in `eslint.config.mjs`) |
| `npm test` | Run all Vitest unit & SSR component tests |
| `npm run test:e2e` | Run Playwright Chromium E2E tests (auth, mobile intern, desktop HR) |
| `npm run test:integration` | Database tests (needs a throwaway `TEST_DATABASE_URL`) |
| `npm run test:e2e:real` | Real-mode browser tests: production build, real sign-in and email, throwaway `E2E_REAL_DATABASE_URL` ([how](./docs/qa-automation.md)) |
| `npm run prisma:deploy` | Apply migrations to the configured database |
| `npm run docs:screenshots` | Regenerate HR guide screenshots in sample-data mode |
| `scripts/backup-db.ps1` | Back up the database to a file ([how](./docs/vercel-deployment.md#8-backups)) |
| `npm run worker` | Run the persistent Jev & retention cleanup worker |

---

## Security Highlights

- **In-App QR Protocol (`trchr1.`):** Signed HS256 JWS tokens prefixed with `trchr1.` cannot be opened by native phone cameras or Google Lens.
- **Anti-Spoofing & Presence Checks:** Validates server-side SHA-256 photo digests, non-blank camera pixel variance (`frameVariance >= 6`), post-intent GPS temporal ordering (`capturedAtUtc >= intent.issuedAtUtc`), synthetic mock-GPS rejection (`accuracyMeters <= 0.5`), zero-jitter coordinate flagging, and 12-hour `HttpOnly` device-cookie (`trchr_did`) buddy-punching detection.
- **Database Integrity:** PostgreSQL `btree_gist` exclusion constraints prevent overlapping attendance sessions; partial unique indexes enforce single active internship, single open session, and single open correction per day.
- **HTTP Hardening:** Same-origin CSRF enforcement (`assertSameOrigin`), strict Zod JSON parsing, CSP, `Permissions-Policy`, `X-Frame-Options: DENY`, and production `Strict-Transport-Security` (HSTS).

---

## Documentation

- [docs/hr-guide/README.md](./docs/hr-guide/README.md) — Plain-English HR guide with annotated screenshots, privacy guide, troubleshooting, glossary, and printable quick card
- [CONTEXT.md](./CONTEXT.md) — Canonical domain glossary of TRCHR business terms and roles
- [docs/handoff.md](./docs/handoff.md) — Current open work, deployment gates, and pre-pilot hand checks
- [docs/known-issues.md](./docs/known-issues.md) — Open bugs, known limits, past fixes, and engineering lessons
- [docs/project-status.md](./docs/project-status.md) — Audited checklist of implemented features, verification baseline, and deferred items
- [docs/database.md](./docs/database.md) — Which databases exist (production, test, old), migrations, test databases and backups
- [docs/vercel-deployment.md](./docs/vercel-deployment.md) — Vercel + Neon deployment guide, environment variables matrix, cron setup, and go-live QA checklist
- [docs/environment-and-apis.md](./docs/environment-and-apis.md) — `.env` vs `.env.local`, self-generated keys, and external service setup
- [docs/mobile-testing.md](./docs/mobile-testing.md) — Physical iOS Safari & Android Chrome testing guide
- [docs/qa-automation.md](./docs/qa-automation.md) — What runs on every pull request and nightly, how to read failures, and how to turn each layer off
