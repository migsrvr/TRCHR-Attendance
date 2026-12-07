# Handoff: open work

Last updated: 2026-12-07. All pull requests up to #17 are merged, and `main` is live at https://trchr-attendance.vercel.app.

This page lists only what is still open. What has been fixed, and why, is in [known-issues.md](./known-issues.md).

## Read first

- [`CLAUDE.md`](../CLAUDE.md): repository rules. The repo is public, merging to `main` deploys to production, schema changes go to production first with the owner's OK, write tests first, and never touch production data or secrets without asking.
- [known-issues.md](./known-issues.md), especially "Lessons".
- Who may do what lives only in `src/lib/auth/permissions.ts` (`can(role, action)`).

## Open pull requests (waiting for the owner to merge)

- **#18 `fix/staff-account-races`:** two people disabling accounts at once could switch off the last active HR or IT account, and two HR users could both invite the first IT account. The checks and updates are now serialized.
- **#19 `fix/eslint-next16-clean`:** clears the 12 Next.js 16 lint warnings and makes those rules errors. Also drops a late wall photo after a reset and adds tests for the scan logic that moved. Run the real-mode scan tests before merging.
- **`docs/status-refresh`:** brings [project-status.md](./project-status.md) up to date and adds this page.

## Bugs and gaps to fix

1. **No holiday calendar.** A holiday on a policy workday shows as "No scans" and counts as a workday in hours and the DTR. The owner deferred this.
2. **`npm audit` advisories that need major upgrades** (11 on 2026-12-07; details in [project-status.md](./project-status.md)):
   - Vitest 5 (includes the 2 critical ones; test tooling only, with `vite` and `esbuild`)
   - Zod 4 (touches app validation)
   - Prisma's config loader (`effect`, `deepmerge-ts`)
3. **Nightly Claude QA is off, and it explored only lightly when it ran.** It needs a stricter checklist before it is worth turning back on. Files: `.github/workflows/claude-qa.yml` and `.github/claude/qa-charter.md`.

## Not yet checked by hand on production

- Scan a printed poster with a real iPhone and a real Android phone. This is the first release with the zxing-wasm decoder.
- Invite the first IT account (Setup → HR and IT team), sign in as IT and click around.
- Delete a test intern (never a real one). Check that the audit log keeps one `intern.deleted` entry.
- Open the DTR and check the dates shown under "This month so far", "Whole month", "Last month" and "Custom".

## Still needed before the pilot (owner and company)

- Company approval of the privacy wording, with a named contact. [`src/app/privacy/page.tsx`](../src/app/privacy/page.tsx) is a draft. If the meaning changes, change `PRIVACY_NOTICE_VERSION` in `src/lib/privacy.ts`.
- HR's real policy values and office pin, and agreement to keep scan photos for 60 days.
- A free SMTP mailbox for the app.
- A phone trial at the office entrance ([mobile-testing.md](./mobile-testing.md)), especially camera switching on iPhone.
- A real backup and restore rehearsal with `scripts/backup-db.ps1`.
