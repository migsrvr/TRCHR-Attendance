# Project Status

**Project:** Top Realty Intern Attendance System (`TRCHR`)
**Last checked:** 2026-12-03, branch `pilot-readiness`
**State:** deployed 2026-12-03 to https://trchr-attendance.vercel.app (Vercel Hobby, Neon Free), first HR account created. Not yet used by real interns; the items in section 3 are still open. Bugs and fixes: [known-issues.md](./known-issues.md).

---

## 1. Verified on this branch

| Check | Result |
| --- | --- |
| `npm run typecheck`, `npm run lint` | No errors or warnings |
| `npm test` | 455 passed; 11 database tests skipped without `TEST_DATABASE_URL` |
| `npm run test:integration` | 11 passed against a temporary local PostgreSQL 17 (**not** against Neon) |
| `npm run test:e2e` | 10 passed (Chromium, fixture data, camera off) |
| `npm run build` | Succeeds |
| `npx tsx scripts/eval-jev.ts` | 3 of 3, **stub mode only** |

Not verified: a real phone, real email delivery, a Vercel deployment, Neon with these changes, the live Jev API, load.

## 2. What changed for the pilot

- **Production safety:** fixture mode is always off in production; scan photos are deleted after `PHOTO_RETENTION_DAYS` (default 90) while hashes and location stay.
- **Scanning:** code, then selfie, then location, then save. No selfie means no scan. Time in is refused outside the internship dates or while an earlier day is still open.
- **Accounts:** password reset links for active users; HR can correct an intern's name and email; failed emails are reported; completed interns keep read-only history.
- **Privacy:** public `/privacy` page, accepted at intern password setup, version recorded in the audit log.
- **Corrections:** sessions must match the date, future times are refused, overlaps with an open session that day are refused, missed workdays show in History.
- **Offices, reports, audit:** print pages require HR; expired posters cannot be printed; days with unfinished sessions show "Partly pending"; workdays follow the policy; audit filters use office days and exports do not silently cut off.

## 3. Needed before the pilot

- [ ] Company approval of the privacy wording and a named contact ([src/app/privacy/page.tsx](../src/app/privacy/page.tsx) is a draft). Change `PRIVACY_NOTICE_VERSION` in [src/lib/privacy.ts](../src/lib/privacy.ts) if the meaning changes.
- [ ] HR's real policy values and office pin, and company agreement to keeping scan photos 60 days.
- [ ] A free SMTP mailbox for the app. (Decided: stay on free tiers; the accepted terms risk and limits are in [vercel-deployment.md](./vercel-deployment.md).)
- [ ] The deployment steps in [vercel-deployment.md](./vercel-deployment.md).
- [ ] A phone trial at the office entrance ([mobile-testing.md](./mobile-testing.md)), especially iPhone camera switching.
- [ ] A real backup and restore rehearsal with `scripts/backup-db.ps1` (not yet run against a real `pg_dump`).
- [ ] Accept or schedule the remaining `npm audit` findings (section 5).

## 4. Known limits

- Server checks cannot prove a selfie is live or real. HR looking at the photos is the real check.
- No holiday calendar: a holiday on a policy workday shows as "No scans" in History and counts as a workday.
- HR cannot edit attendance directly; changes go through intern correction requests.
- No DTR PDF (CSV only), dark theme, or in-app notifications.
- One office is used by the HR screens.
- Rate limits are kept in memory, so each Vercel instance counts separately.
- The advisory reading runs right after a correction is sent; the daily cron is the only retry.
- Timeline views assume 08:00–19:00 office hours: [src/lib/db/cache.ts](../src/lib/db/cache.ts) reads schedule fields the policy does not store. Credit calculation is not affected.
- No restricted database roles, monitoring, load test, or labelled Jev evaluation.
- Setup links last 72 hours; QR posters last 30 days and must be reprinted monthly.

## 5. Dependency warnings (`npm audit`, 2026-12-03)

`npm audit fix` was applied (Next.js 15.5.28 to 15.5.29 among others). 13 advisories remain (2 critical, 7 high, 4 moderate):

- Vitest and its packages, including both critical ones: test tooling. The fix is Vitest 5, a major upgrade.
- `postcss` bundled inside `next`: the fix is Next.js 16, a major upgrade.
- `deepmerge-ts` and `effect`, inside the Prisma command-line tool: npm marks them fixable, but `npm audit fix` did not change them.
- `zod` 3, about very large inputs: the fix is Zod 4, a major upgrade.
