# Design Specification: Pilot Readiness Fixes

**Date:** 2026-12-03  
**Status:** Approved  
**Project:** Top Realty Intern Attendance System (`TRCHR`)

**Change from the approved plan:** Claude writes all code. OpenCode only offers Muse 1.3 as a "contributor" model that may train on the code, so it is not used.

---

## Context
A whole-repo audit found bugs beyond the first readiness review. You chose to fix them all before deploying. This plan replaces the earlier one.

**Your decisions:** reject a scan when the camera fails; HR gets name/email correction only (no attendance editing); completed interns keep read-only history; reports follow the policy's workdays; add the missing tests (no DTR PDF or dark theme yet); keep photos in the database with auto-delete; stay on Vercel; up to 20 interns.

A second pass confirmed 22 of 23 findings by reading code (a few as overstated). The stray `.pyc` is the 23rd. **No database schema change is needed.**

**Corrections to the earlier review:** without SMTP most invites *report success and send nothing*. `USE_MOCK_APIS=1` opens pages and exports with sample data, but real changes still need sign-in.

Paths below are under `src/`.

## Slice 1: Production safety
- `lib/auth/session.ts`: mock mode is always off when `NODE_ENV=production`.
- `worker/retention.ts`: remove selfie and wall photo data older than `PHOTO_RETENTION_DAYS` (default 90); keep row, hashes and GPS; add `photosPurgedAtUtc`. An invalid value deletes nothing and warns.
- `package.json`: add `prisma:deploy` (`prisma migrate deploy`).
- Delete `scripts/send_mail.py` and the tracked `.pyc`; ignore `__pycache__/`.

## Slice 2: Scanning
- **Slow selfie fails** (`lib/ui/scan-state.ts`, `app/(intern)/scan/scan-client.tsx`): reorder to intent, selfie, location, save. New `selfie` step with no request timer. Intent lifetime 60s to 180s (`modules/attendance/credit.ts`).
- **No real selfie, no scan** (`lib/device/photo-capture.ts`, `scan-selfie-view.tsx`): placeholder frames only in mock mode. Camera failure ends in `no-selfie` with a correction link. Wall photo stays optional.
- **False text** (`components/views/auth/welcome-camera.tsx`, `lib/ui/scan-copy.ts`): say photos are saved; link `/privacy`.
- **Phone clock:** server returns `serverNowUtc` with the intent; client adjusts the location timestamp.
- **Internship dates:** block Time In before the start or after the end date; Time Out still allowed.
- **Forgotten Time Out:** new `PREVIOUS_SESSION_OPEN` message telling the intern to scan OUT, scan IN, then file a correction.
- **Time Out overlap:** return a clear 409 instead of a 500.
- **Robustness:** shared-device check queries only what it needs, transaction timeout 15s; request size cap fits two maximum photos.

## Slice 3: Accounts, sign-in, privacy
- "Send password reset link" for active interns and HR (`account-actions.tsx`, `hr-team-view.tsx`); the server already supports it.
- Email failures are shown: create/invite return `emailSent:false` with a warning; resend and ask-correction return 502.
- Disable Better Auth `/update-user` so interns cannot rename themselves.
- Sign-in limit 30 per minute per IP (setup-password too), for a shared office network.
- Setting a password revokes old sessions; re-enabling a never-activated user returns them to pending.
- **HR edits intern name and email:** uniqueness check, audit entry, revoke sessions and setup links, notify.
- **Completed interns:** read-only history for the latest completed internship; no scans or corrections.
- **Privacy:** public `/privacy`, required checkbox at intern password setup, checked before the one-time link is used, version recorded in the audit log, linked from the scan screen.

## Slice 4: Corrections
- Reject a session that is void or on a different date; re-check at approval for rows already pending.
- Approval overlap check includes open sessions.
- Reject future-dated times.
- Check whether History can start a correction for a day with no records (unverified); fix if not.
- Process the Jev job right after create, comment and retry with `after()`; daily cron stays as backup.

## Slice 5: Offices and page guards
- `requirePageHr()` first in both QR print pages and both detail-page `generateMetadata`.
- Expired checkpoints cannot be printed; the page says "Rotate first".
- New policies take effect at office-local midnight (existing published ones unchanged).

## Slice 6: Reports and audit log
- A day with a pending session still shows completed credit, labelled "Partly pending".
- Weekends and workday counts follow the policy.
- Audit date filter uses office days, filters before paging; export up to 10,000 and fails loudly beyond.

## Slice 7: Missing tests
Module tests for accounts, offices, attendance, corrections, reports. PostgreSQL cases: rollback before commit, expired login, DTR during a concurrent correction, open-session overlap, photo purge. Playwright: a full mock Time In.

## Slice 8: Docs
Update `project-status.md`, `environment-and-apis.md`, `mobile-testing.md`, `vercel-deployment.md`, `.env.example`.

## Left as is
Holiday calendar, HR attendance editing, DTR PDF, dark theme, notification centre, multi-office, shared rate limiting, restricted database roles, monitoring, load test, labelled Jev evaluation, setup-link (72h) and QR (30 day) lifetimes.

## Verification
`npm run typecheck`, `lint`, `test`, `test:e2e`, `build`, `npm audit`, and the integration suite.
**Needed from you:** `TEST_DATABASE_URL` for a throwaway Neon branch. Without it the database tests and photo purge stay unverified.

## Deploy (after the fixes, each step with your OK)
1. Merge into the branch Vercel deploys (`main` is currently 4 commits behind `production`).
2. Settle the plan: Hobby is non-commercial only, so Pro or Vercel Support's written OK.
3. New Neon production database in `us-east-2`; pooled `DATABASE_URL`, unpooled `DIRECT_URL`.
4. Company SMTP mailbox; fresh auth, QR and cron secrets.
5. `prisma:deploy`, then seed with a real HR email; create a second HR account.
6. Real office pin and policy, then print QR posters (monthly).
7. Phone trial at the entrance (iOS camera switching in particular), backup/restore rehearsal, Google Forms kept running in parallel.

**Also needed from the company:** approved privacy wording and contact person; HR's policy values and photo retention period.

## Risks
- More scans will be rejected now that the placeholder is gone, so expect more correction requests.
- The front camera may start slowly on iPhone; only a real device shows it.
- Server checks cannot prove a photo is live or real; HR review of photos is the only real check.
- Looser sign-in limits allow more password guessing.
