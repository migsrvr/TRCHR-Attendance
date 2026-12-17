# Handoff: open work

Last updated: 2026-12-17. All pull requests up to #35 are merged to `main`, which Vercel deploys to https://trchr-attendance.vercel.app (live since early December 2026). No real interns have used the app yet.

This page lists what is still open. What has been fixed, and why, is in [known-issues.md](./known-issues.md). The plain-English HR user guide is in [hr-guide/README.md](./hr-guide/README.md).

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

## Shipped on `main` in PRs #33–#35

- **#33 `fix/open-bugs`:** correction previews use the policy in effect at the proposed Time in (`pickPolicyInEffect`); fixed the local `postgres-office-network.test.ts` failure.
- **#34 `feat/holiday-calendar`:** office Holiday Calendar (`/hr/setup/holidays`) with Philippine presets, used by workdays, pace, review SLA, History and DTR/CSV; IT has read-only access. Migration `0006_office_holidays`. Also includes the plain-English wording change (`Time in` / `Time out`, status labels, Audit log).
- **#35 `docs/refresh-and-hr-guide`:** HR user guide ([hr-guide/README.md](./hr-guide/README.md)) with screenshots, and refreshed project docs.

## Remaining open items

1. **Confirm `0006_office_holidays` is applied to production and `/api/v1/health/ready` reports ok.** Nobody has confirmed this since #34 was merged. Until it is applied, Setup → Holidays shows "The database needs an update. Tell IT." and holidays are ignored in workday math. Ask the owner before running `npm run prisma:deploy` against production.
2. **`npm audit` advisories that need major upgrades** (details in [project-status.md](./project-status.md)):
   - Vitest 5 (test tooling only, with `vite` and `esbuild`)
   - Zod 4 (touches app validation)
   - Prisma 6's config loader (`effect`, `deepmerge-ts`)
3. **Claude QA needs a stricter charter.** The workflow is enabled, but its nightly schedule has never produced a run; every run so far was started by hand, and those runs explored only lightly. Files: `.github/workflows/claude-qa.yml` and `.github/claude/qa-charter.md`.

## Not yet checked by hand on production

- Scan a printed poster with a real iPhone and a real Android phone (`zxing-wasm` decoder).
- Invite the first IT account (Setup → HR and IT team), sign in as IT, and verify read-only setup pages (including Holidays) and hidden scan photos.
- Configure the Office Wi-Fi IP list (Setup → Office and QR → **Add this network**), test a scan on mobile data, and press **Mark checked**.
- Once `0006_office_holidays` is confirmed applied, open Setup → Holidays, press **Load PH holidays for 2026**, and verify a DTR preview with holidays.
- Delete a test intern (never a real one) and confirm the audit log keeps one `Deleted intern` entry.
- Verify `/api/v1/health/ready` returns ok after each deploy.

## Still needed before the pilot (owner and company)

- Company approval of the privacy wording, with a named contact. [`src/app/privacy/page.tsx`](../src/app/privacy/page.tsx) is a draft. If the meaning changes, change `PRIVACY_NOTICE_VERSION` in `src/lib/privacy.ts`.
- HR's real policy values, office pin, office Wi-Fi IPs, holiday calendar, and agreement to keep scan photos for 60 days.
- A free SMTP mailbox for the app.
- A phone trial at the office entrance ([mobile-testing.md](./mobile-testing.md)), especially camera switching on iPhone.
- A real backup and restore rehearsal with `scripts/backup-db.ps1`.
