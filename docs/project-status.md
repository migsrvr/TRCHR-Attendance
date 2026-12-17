# Project Status

**Project:** Top Realty Intern Attendance System (`TRCHR`)
**Last checked:** 2026-12-17 (`main` at PR #35)
**State:** live at https://trchr-attendance.vercel.app (Vercel Hobby, Neon Free) since 2026-12-03. Vercel deploys from `main`, and everything up to PR #35 is merged there. Migration `0006_office_holidays` is not yet confirmed on production (section 3). Not yet used by real interns; the items in section 3 are still open. Open work: [handoff.md](./handoff.md). Bugs and fixes: [known-issues.md](./known-issues.md). HR user guide: [hr-guide/README.md](./hr-guide/README.md).

---

## 1. Verified baseline (last measured 2026-12-10)

| Check | Result |
| --- | --- |
| `npm run typecheck` | No errors |
| `npm run lint` | Clean (0 errors, 0 warnings; Next.js 16 rules enforced as errors) |
| `npm test` | 781 passed; 77 database tests skipped without `TEST_DATABASE_URL` |
| `npm run test:integration` | 77 database tests across 13 files; CI runs them on every pull request against a throwaway PostgreSQL (**not** Neon) |
| `npm run test:e2e` | 11 tests (Chromium, sample data, camera off) |
| `npm run test:e2e:real` | 13 tests against a real database and test inbox (CI) |
| `npm run build` | Succeeds |

Not verified: a real phone with the `zxing-wasm` decoder, real email delivery from the company mailbox, the live Jev API, load.

## 2. What the app does now

- **Scanning & validation:** code, then selfie, then location, then save. No selfie means no scan. Time in is refused outside internship dates or while an earlier day is still open. Posters are read with `zxing-wasm` (with `@zxing/browser` fallback). Refused scans show exact plain-English refusal reasons on the intern profile, Attendance, and Reviews.
- **Office Wi-Fi check & Mark checked:** optional Office Wi-Fi public IP allowlist (with **Add this network**) flags off-network scans (`Not on office Wi-Fi`) alongside repeated refused tries, shared phone (<12h), and zero-jitter GPS warnings; HR clears flagged scans with **Mark checked**.
- **Roles:** intern, HR, and IT. IT sees every HR page, report, export, and the audit log, and manages accounts, but cannot review corrections, edit internships, change office/QR/policies/holidays/departments, or see scan photos. Who may do what lives only in `src/lib/auth/permissions.ts`.
- **Accounts:** setup and password reset links (sent before older links are retired); serialized staff disable/invite checks; HR can correct an intern's name and email; HR or IT can permanently delete an intern with all their records while keeping one `Deleted intern` audit summary; completed interns keep read-only history.
- **Holiday Calendar (with PH presets):** Setup → Holidays (`/hr/setup/holidays`) lets HR add, edit, delete, and idempotently load standard Philippine nationwide holidays (`Regular holiday`, `Special non-working day`, `Office closure`); IT has read-only access. Unworked holidays are excluded from workday math, pace, and correction review SLA, show as quiet banners on Overview/Intern Home and muted `Holiday` rows on Intern History and DTR/CSV; worked holidays credit hours normally and note `Holiday: <Name>`. (Needs migration `0006_office_holidays` on the database; not yet confirmed on production.)
- **Policies & Setup hardening:** scheduled future policy versions show as **Scheduled** and take effect automatically at office-local midnight; correction previews use the policy in effect at the proposed Time in; `/api/v1/health/ready` checks applied migrations, mapped columns, and QR signing keys; Setup pages survive lagging migrations with a clear **Tell IT** notice.
- **Plain-English UI & Audit Log:** standardized `Time in` / `Time out` copy across all screens, plain-English status badges (`Overdue (3+ days)`, `Held for review`, `Refused scan`, `Cancelled`, `Replaced`), Attendance drawer (`Recorded hours`, `Total time`, `Approved changes`, `Live photo checked`), Reviews (`Suggested category`, `% match`, `Details completeness`), DTR (`Report options`, `Trimmed to schedule`), and plain-English Audit Log actions, resource labels, and `Reference` codes.
- **Performance & reliability:** query-budgeted HR Overview and Setup pages (with `0005_policy_session_index`), lazy binary scan-photo reads (avoiding base64 payloads on list/drawer/review queries), 404 checks on malformed path IDs, outage-safe session checks, `Retry-After` headers on 429s, client request timeouts, and 8-character error `Reference` screens.
- **Privacy & documentation:** public `/privacy` page accepted at intern setup; scan photos purged after `PHOTO_RETENTION_DAYS` (60 in production; 90 default); complete plain-English HR user guide in [docs/hr-guide/README.md](./hr-guide/README.md) with automated sample-data screenshots (`npm run docs:screenshots`).

## 3. Needed before the pilot

- [ ] Confirm migration `0006_office_holidays` is applied to production and `/api/v1/health/ready` reports ok (ask the owner first).
- [ ] Company approval of the privacy wording and a named contact ([src/app/privacy/page.tsx](../src/app/privacy/page.tsx) is a draft). Change `PRIVACY_NOTICE_VERSION` in [src/lib/privacy.ts](../src/lib/privacy.ts) if the meaning changes.
- [ ] HR's real policy values, office pin, Office Wi-Fi IP list, holiday calendar, and company agreement to keeping scan photos 60 days.
- [ ] A free SMTP mailbox for the app. (Decided: stay on free tiers; the accepted terms risk and limits are in [vercel-deployment.md](./vercel-deployment.md).)
- [ ] A phone trial at the office entrance ([mobile-testing.md](./mobile-testing.md)), especially iPhone camera switching and reading printed posters.
- [ ] A real backup and restore rehearsal with `scripts/backup-db.ps1` (not yet run against a real `pg_dump`).
- [ ] Hand checks on production listed in [handoff.md](./handoff.md): first IT account, Office Wi-Fi **Mark checked**, Holidays & DTR preview, deleting a test intern.
- [ ] Accept or schedule the remaining `npm audit` findings (section 5).

## 4. Known limits

- Server checks cannot prove a selfie is live or real. HR looking at the photos is the real check.
- The Office Wi-Fi check flags off-network scans for HR but does not block them; phones on mobile data or unlisted office lines get flagged until marked checked or added.
- HR cannot edit attendance directly; changes go through intern correction requests.
- No DTR PDF (CSV only), dark theme, or in-app notifications.
- One office is used by the HR screens.
- Rate limits are kept in memory, so each Vercel instance counts separately.
- The advisory reading runs right after a correction is sent; the daily cron is the only retry.
- No restricted database roles, monitoring, load test, or labelled Jev evaluation.
- Setup links last 72 hours; QR posters default to 30 days and must be reprinted when they expire.

## 5. Dependency warnings (`npm audit`)

Advisories remain in packages that require major upgrades:

- Vitest and its packages (`vite`, `vite-node`, `@vitest/mocker`, `tinypool`, `esbuild`): test tooling only. Fix requires Vitest 5.
- `effect` and `deepmerge-ts`, inside Prisma 6's config loader (`prisma`, `@prisma/config`): command-line tool only.
- `zod` 3, about very large inputs: fix requires Zod 4, which touches app validation.
