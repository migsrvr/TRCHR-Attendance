# Handoff: open work

Last updated: 2026-12-10. All pull requests up to #32 are merged to `main` (live at https://trchr-attendance.vercel.app), and four stacked branches sit ready for review and merge.

This page lists what is still open and what needs attention before/after merging. What has been fixed, and why, is in [known-issues.md](./known-issues.md). The plain-English HR user guide is in [hr-guide/README.md](./hr-guide/README.md).

## Read first

- [`CLAUDE.md`](../CLAUDE.md): repository rules. The repo is public, merging to `main` deploys to production, schema changes go to production first with the owner's OK, write tests first, and never touch production data or secrets without asking.
- [known-issues.md](./known-issues.md), especially "Lessons".
- [CONTEXT.md](../CONTEXT.md): canonical business terms and roles.
- Who may do what lives only in `src/lib/auth/permissions.ts` (`can(role, action)`).

## Shipped on `main` since PR #17 (PRs #18–#32)

- **#18–#20:** serialized staff account disable/invite races (`fix/staff-account-races`), cleared all Next.js 16 ESLint warnings and made them errors (`fix/eslint-next16-clean`), status refresh (`docs/status-refresh`).
- **#21–#23:** scan validation hardening & refused scan reason display (`fix/scan-validation-gaps`), Office Wi-Fi IP allowlist & **Mark checked** workflow (`feat/office-network-check`, migration `0003_office_networks`).
- **#24–#27:** database indexes (`perf/indexes`, migration `0004_...`), hours/workday/pace fixes (`fix/hours-and-workdays`), tap targets/wrapping/prefetching (`chore/ui-polish`), lazy scan-photo reads (`perf/photo-reads`).
- **#28–#32:** client timeout & error handling (`fix/client-requests`), 404 path ID checks, outage handling, `Retry-After` and error digest screens (`fix/server-edges`), HR Overview query reduction (`perf/hr-overview`), Setup hardening & `/api/v1/health/ready` schema/QR key checks (`fix/setup-hardening`), Setup page query reduction (`perf/setup-pages`, migration `0005_policy_session_index`).

## Stacked PRs (waiting for owner review and merge)

Merge in order:

1. **`fix/open-bugs`**: uses `pickPolicyInEffect` at the proposed Time in for intern and HR correction previews (so scheduled future policies never skew previews), and fixes the `postgres-office-network.test.ts` local test failure.
2. **`chore/plain-english-wordings`**: standardizes all user-facing UI labels to plain English and `Time in` / `Time out` (Overview KPIs, status badges, Attendance drawer, Reviews `Suggested category`, DTR `Report options`, Office Setup & Policies, plain-English Audit Log + `Reference`).
3. **`feat/holiday-calendar`**: adds office-scoped Holiday Calendar (`/hr/setup/holidays`) with Regular, Special non-working, and Office closure types, one-click Philippine nationwide holiday presets (`Load PH holidays for [Year]`), IT view-only access, and workday/pace/SLA/Intern History/DTR/CSV integration.
   - **Production migration gate:** apply migration `0006_office_holidays` (`npm run prisma:deploy`) to the production database **before** merging `feat/holiday-calendar`, then verify `/api/v1/health/ready`. (Hot reads fail open to `[]` and Setup → Holidays shows `SchemaBehindNotice` until applied.)
4. **`docs/refresh-and-hr-guide`**: completes the HR user guide ([docs/hr-guide/README.md](./hr-guide/README.md)) including privacy, troubleshooting/glossary, desk quick card, Holidays coverage, regenerated annotated screenshots (`npm run docs:screenshots`), and refreshes core repository docs (`README.md`, `CLAUDE.md`, `docs/handoff.md`, `docs/project-status.md`, `docs/known-issues.md`).

## Remaining open items

1. **`npm audit` advisories that need major upgrades** (details in [project-status.md](./project-status.md)):
   - Vitest 5 (test tooling only, with `vite` and `esbuild`)
   - Zod 4 (touches app validation)
   - Prisma 6's config loader (`effect`, `deepmerge-ts`)
2. **Nightly Claude QA is off, and it explored only lightly when it ran.** It needs a stricter checklist before it is worth turning back on. Files: `.github/workflows/claude-qa.yml` and `.github/claude/qa-charter.md`.

## Not yet checked by hand on production

- Scan a printed poster with a real iPhone and a real Android phone (`zxing-wasm` decoder).
- Invite the first IT account (Setup → HR and IT team), sign in as IT, and verify read-only setup pages (including Holidays) and hidden scan photos.
- Configure the Office Wi-Fi IP list (Setup → Office and QR → **Add this network**), test a scan on mobile data, and press **Mark checked**.
- After applying `0006_office_holidays` and deploying `feat/holiday-calendar`, open Setup → Holidays, press **Load PH holidays for 2026**, and verify a DTR preview with holidays.
- Delete a test intern (never a real one) and confirm the audit log keeps one `Deleted intern` entry.
- Verify `/api/v1/health/ready` returns healthy after deploy.

## Still needed before the pilot (owner and company)

- Company approval of the privacy wording, with a named contact. [`src/app/privacy/page.tsx`](../src/app/privacy/page.tsx) is a draft. If the meaning changes, change `PRIVACY_NOTICE_VERSION` in `src/lib/privacy.ts`.
- HR's real policy values, office pin, office Wi-Fi IPs, holiday calendar, and agreement to keep scan photos for 60 days.
- A free SMTP mailbox for the app.
- A phone trial at the office entrance ([mobile-testing.md](./mobile-testing.md)), especially camera switching on iPhone.
- A real backup and restore rehearsal with `scripts/backup-db.ps1`.
