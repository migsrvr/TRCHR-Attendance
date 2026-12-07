# Project Status

**Project:** Top Realty Intern Attendance System (`TRCHR`)
**Last checked:** 2026-12-07, `main` at PR #17
**State:** live at https://trchr-attendance.vercel.app (Vercel Hobby, Neon Free) since 2026-12-03, with everything up to PR #17. Not yet used by real interns; the items in section 3 are still open. Open work: [handoff.md](./handoff.md). Bugs and fixes: [known-issues.md](./known-issues.md).

---

## 1. Verified on `main`

| Check | Result |
| --- | --- |
| `npm run typecheck` | No errors |
| `npm test` | 549 passed; 26 database tests skipped without `TEST_DATABASE_URL` |
| `npm run test:integration` | 26 database tests; CI runs them on every pull request against a throwaway PostgreSQL (**not** Neon) |
| `npm run test:e2e` | 10 tests (Chromium, sample data, camera off) |
| `npm run test:e2e:real` | 9 tests against a real database and test inbox (CI) |
| `npm run build` | Succeeds |

`npm run lint` shows 12 warnings from the new Next.js 16 rules on `main`; PR #19 clears them.

Not verified: a real phone with the zxing-wasm decoder, real email delivery from the company mailbox, the live Jev API, load.

## 2. What the app does now

- **Scanning:** code, then selfie, then location, then save. No selfie means no scan. Time in is refused outside the internship dates or while an earlier day is still open. Posters are read with zxing-wasm.
- **Roles:** intern, HR and IT. IT sees every HR page, report, export and the audit log, and manages accounts, but cannot review corrections, change offices or policies, or see scan photos. Who may do what is only in `src/lib/auth/permissions.ts`.
- **Accounts:** setup and password reset links (sent before older links are retired); HR can correct an intern's name and email; HR or IT can delete an intern with all their records, and the audit log keeps one `intern.deleted` entry; completed interns keep read-only history.
- **Privacy:** public `/privacy` page, accepted at intern password setup, version recorded in the audit log. Scan photos are deleted after `PHOTO_RETENTION_DAYS` (60 in production; 90 if unset), while hashes and location stay.
- **Corrections:** sessions must match the date, future times are refused, overlaps with an open session that day are refused, missed workdays show in History.
- **Reports and audit:** the DTR opens on "This month so far" (also "Whole month", "Last month", "Custom"), and the CSV uses the same range; days with unfinished sessions show "Partly pending"; workdays follow the policy; timelines use the policy's own work hours; audit filters use office days and exports refuse more than 10,000 rows.

## 3. Needed before the pilot

- [ ] Company approval of the privacy wording and a named contact ([src/app/privacy/page.tsx](../src/app/privacy/page.tsx) is a draft). Change `PRIVACY_NOTICE_VERSION` in [src/lib/privacy.ts](../src/lib/privacy.ts) if the meaning changes.
- [ ] HR's real policy values and office pin, and company agreement to keeping scan photos 60 days.
- [ ] A free SMTP mailbox for the app. (Decided: stay on free tiers; the accepted terms risk and limits are in [vercel-deployment.md](./vercel-deployment.md).)
- [ ] A phone trial at the office entrance ([mobile-testing.md](./mobile-testing.md)), especially iPhone camera switching and reading printed posters.
- [ ] A real backup and restore rehearsal with `scripts/backup-db.ps1` (not yet run against a real `pg_dump`).
- [ ] Hand checks on production listed in [handoff.md](./handoff.md): first IT account, deleting a test intern, DTR periods.
- [ ] Accept or schedule the remaining `npm audit` findings (section 5).

## 4. Known limits

- Server checks cannot prove a selfie is live or real. HR looking at the photos is the real check.
- No holiday calendar: a holiday on a policy workday shows as "No scans" in History and counts as a workday.
- HR cannot edit attendance directly; changes go through intern correction requests.
- No DTR PDF (CSV only), dark theme, or in-app notifications.
- One office is used by the HR screens.
- Rate limits are kept in memory, so each Vercel instance counts separately.
- The advisory reading runs right after a correction is sent; the daily cron is the only retry.
- No restricted database roles, monitoring, load test, or labelled Jev evaluation.
- Setup links last 72 hours; QR posters default to 30 days and must be reprinted when they expire.

## 5. Dependency warnings (`npm audit`, 2026-12-07)

11 advisories remain (2 critical, 6 high, 3 moderate). All need major upgrades:

- Vitest and its packages (`vite`, `vite-node`, `@vitest/mocker`, `tinypool`, `esbuild`), including both critical ones: test tooling only. The fix is Vitest 5.
- `effect` and `deepmerge-ts`, inside Prisma 6's config loader (`prisma`, `@prisma/config`): command-line tool only.
- `zod` 3, about very large inputs: the fix is Zod 4, which touches app validation.

The `postcss` advisory from Next.js 15 is gone since the Next.js 16 upgrade.
