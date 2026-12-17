# Known issues, fixes and lessons

Read this before changing code. When you find or fix a bug, update this file in the same pull request.

Last updated: 2026-12-17.

## Open bugs

No known open bugs.

## Known limits (by design or deferred)

- The server cannot prove a selfie is live or real. HR reviewing photos is the real check.
- The server trusts the location and photo details the phone reports. A fake-GPS app, or a photo of a poster plus a hand-made request, can be credited from anywhere. The office Wi-Fi check flags such scans for HR when the office network is set, but does not block them.
- The Wi-Fi check trusts the `x-real-ip` / `x-forwarded-for` headers. Vercel sets them, so the phone cannot choose them there; behind any other proxy they could be forged. Phones on mobile data, or offices with several internet lines, get flagged until each line is added.
- Needs you on the Overview lists the six oldest items. Flagged scans are in the count (and the Reviews badge, like held sessions), but with a long queue a new one is only listed once older items are cleared.
- With the default 60 m radius, honest scans from the sidewalk or parking lot (about 35–55 m from the pin) pass. The owner accepted this.
- HR cannot edit attendance directly; changes go through intern correction requests.
- Rate limits are in memory, so each Vercel instance counts separately.
- Runs on free tiers (Vercel Hobby, Neon Free). Limits and the accepted terms risk are in `docs/vercel-deployment.md`.
- `npm audit` advisories remain in Vitest, Vite and esbuild (test tooling only), Prisma 6's config loader (`effect`, `deepmerge-ts`) and Zod 3; fixes need major upgrades.
- No DTR PDF, dark theme, notifications or multi-office screens.

## Fixed

### `fix/ios-location`: scans on iPhones failed at the location step
- Cause (likely; no refused scans were stored, so it failed on the phone): the scan asked for the location only after the selfie, with one cold high-accuracy request (`getCurrentPosition`, 15 s). Indoors, iPhones often answer such a request with "position unavailable" (code 2) or let it time out, and the scan ended on "Your phone couldn't find your location" or "Couldn't get your location in time".
- Fix: `startLocationTracker` in `src/lib/device/location.ts` watches the location (high accuracy) from the moment the server accepts the QR code, so the GPS warms up during the selfie. The location step uses the newest reading if it was taken after the scan started and is at most 20 s old; otherwise it asks again, tries normal accuracy after 12 s or after a code 2 or 3, and gives up after 25 s. Code 1 still shows the "Location is off" screen. The watch stops at the save, on a failure, when the page is hidden and when leaving the page. Server rules are unchanged (`LOCATION_PRE_INTENT`, 30 s age limit, accuracy limit), so a normal-accuracy reading that is too rough is refused as before.
- The two location failure screens now list the settings to check for the phone (iPhone: Location Services, Safari Websites "While Using the App", Precise Location). The welcome and scan screens now say the location is "read only while you scan".
- Not checked on a real iPhone yet; Chromium tests cannot show iOS GPS behaviour. The first-run "Allow location" page was left as it is: it already counts a slow or unavailable fix as allowed.
- Tests: `tests/unit/device-location.test.ts` (fake geolocation: old readings ignored, warm reading reused, stale reading waits, normal-accuracy fallback, denied, overall timeout, watch cleared), `tests/unit/ui-scan-copy.test.ts`, and the real-mode Time in test now checks the watch runs during the selfie and its reading is used with no extra request. The sample-data scan tests set the location once the selfie screen shows.

### `chore/local-test-db`: database tests on a laptop without PostgreSQL
- Database and real-mode tests needed a local PostgreSQL, so on a fresh laptop they only ran in CI. `compose.test.yml` now starts a throwaway PostgreSQL 17 in Docker (in memory, port 5433), and `npm run test:integration:local` / `test:e2e:real:local` / `test:local` run against it. The script sets every database address itself and refuses a non-local host, so `.env` can never send a test run to Neon.
- After a passing run only a summary in `test-summaries/` (git-ignored, newest 20) is kept; test outputs, the real-mode build and the container are removed. A failing run keeps everything for debugging. See `docs/qa-automation.md`.

### `docs/refresh-status`: stale project docs
- `handoff.md` and `project-status.md` still called PRs #33–#35 "stacked, waiting for review". They are merged; migration `0006_office_holidays` is now an open check (confirm it is on production and `/api/v1/health/ready` reports ok).
- `vercel-deployment.md` said nothing was deployed. It now says the app is live, Vercel deploys from `main`, and the old `production` branch is not used.
- `qa-automation.md` still listed the first-frame poster test as `fixme` (fixed in PR #11), gave two different Claude QA turn limits (now 150, as in `claude-qa.yml`), and did not say the nightly schedule has never run (all runs were started by hand).
- `environment-and-apis.md` had an old absolute path on someone's laptop, and now marks Supabase, Render and Railway as not used (production is Vercel and Neon).
- HR guide chapters 10 and 13: an IT account is not required. The code only stops disabling the last active HR or IT account, and HR may invite the first IT account while none is active or waiting for setup.
- README: Node 20+ (CI uses Node 24).

### `chore/code-cleanup`: dead code and stale comments
- Removed `void REVIEW_THRESHOLD_WORKDAYS;` from `src/modules/attendance/index.ts`; it only kept an unused import alive.
- The DTR and audit CSV export routes checked `NODE_ENV === "test"` next to `isMockModeEnabled()`, which already covers tests and is always false in production. They now check `isMockModeEnabled()` only. New unit tests pin that, in production with no one signed in, both answer 401.
- Fixed comments that still said the `/api/v1` scan routes and real HR accounts did not exist yet (`src/lib/scan/api.ts`, `src/lib/ui/view-models.ts`).

### `fix/ci-failures`: tests broken by the wording change
- CI on `main` failed after PRs #34 and #35. The app was right; four tests still used old wording or loose locators. Test changes only.
- `postgres-intern-delete.test.ts` looked for the audit entry by its code `intern.deleted`, but the audit list now shows the plain label ("Deleted intern"). It now looks for `formatAuditAction("intern.deleted")`.
- The correction form has a reason "Missed Time out" next to the "Time out" field, so `getByLabel("Time out")` found two elements. Sample-data and real-mode tests now use `{ exact: true }` for "Time in" and "Time out".
- The reason "Scan or location failed" is now "Scan or GPS problem"; the three real-mode correction tests waited for the old text.
- Setup → Holidays has the page title (h1) and the section heading (h2) both named "Holidays"; the real-mode setup test now asks for the h2, as the sample-data test does.

### `feat/holiday-calendar`: Office-scoped Holiday Calendar and PH presets
- New migration `0006_office_holidays` (`holiday` table and `HolidayType` enum: `REGULAR`, `SPECIAL_NON_WORKING`, `OFFICE_CLOSURE`, unique on `(office_id, date)`). **Apply it to production before merging.**
- Setup → Holidays (`/hr/setup/holidays`) lets HR add, edit, and delete office holidays and load standard Philippine nationwide holidays for any year idempotently; IT has read-only access. Every mutation writes an audit entry and clears the 60 s holidays cache immediately (`expire: 0`).
- Unworked holidays are excluded from workday math (`isWorkday`, `workdaysBetween`, `workdaysSoFar`, `paceDeltaMinutes`) and correction review SLA (`ageWorkdays`), show as muted `Holiday` rows on Intern History and DTR/CSV exports (with no correction link), and display a quiet banner on Intern Home and HR Overview when today is a holiday. Worked holidays credit hours normally and note the holiday name.
- Hot reads fail open to `[]` on `isSchemaBehindError`; Setup → Holidays renders `SchemaBehindNotice` and write routes return 503 `SCHEMA_BEHIND` until migration `0006_office_holidays` is applied.
- Tests: `tests/unit/holidays.test.ts`, `tests/integration/postgres-holidays.test.ts`, plus query-budget, component, CSV, and E2E additions.

### `chore/plain-english-wordings`: Plain-English UI labels and unified Time in / Time out wording
- Standardized user-facing copy across HR, IT, and intern screens to plain English and `Time in` / `Time out` (replacing `clock-in` / `clock-out`, raw dot-case audit action codes, raw revision JSON, and internal jargon).
- Key UI label updates: Overview (`Done for today`, `Missing Time out`), statuses (`Overdue (3+ days)`, `Held for review`, `Refused scan`, `Cancelled`, `Replaced`), Attendance drawer (`Recorded hours`, `Total time`, `Approved changes`, `Live photo checked`, `Open DTR reports`), Reviews (`Suggested category`, `% match`, `Details completeness`, `Previous reading (outdated)`), DTR (`Report options`, `Trimmed to schedule`), Setup (`Max GPS margin of error`, `Office Wi-Fi IP addresses`, `signed QR poster code`, hiding the `Example values` notice once HR saves real settings or publishes a policy), and Audit log (`formatAuditAction`, `formatAuditResourceType`, `Reference`).
- Tests: `tests/unit/audit-format.test.ts`, `tests/unit/revision-format.test.ts`, and updated component/unit/E2E assertions.

### `fix/open-bugs`: Correction preview policy lookup and office network integration test
- `getCorrectionDetailForIntern` and `getCorrectionForReview` in `src/modules/corrections/index.ts` now pick the policy in effect at the proposed Time in via `pickPolicyInEffect` (matching approval) instead of the newest published policy, so scheduled future policies never skew correction previews.
- Fixed the `postgres-office-network.test.ts` failure on local databases where `getHrTodayOverview().needsYou` missed flagged scans due to test-setup ordering.

### `perf/setup-pages`: Setup pages waited on extra database round trips
- Office and QR and Policies first looked up the office, then ran their other queries. They now take the office id and time zone from the 60 s office cache (`getCachedOfficeMetadata`, cleared on office save and policy publish) and send the rest together. Office and QR: same 4 queries, one round trip instead of two. Policies: 1 query instead of 2.
- Departments loaded every internship and its intern to count them (4 queries in three round trips, growing with history). The counts now come from one SQL query: 2 queries, one round trip. Same numbers and order.
- HR and IT team: the office time zone comes from the cache and the "may invite IT" count runs with the staff list (2 queries in one round trip instead of 3 in two).
- New migration `0005_policy_session_index` (merged in PR #32): index on `attendance_session.policy_version_id`. Prisma counts sessions per policy version by grouping the whole table; with the index it reads the small index only (45 pages instead of 1,021 for 50,000 sessions).
- Not changed: the Reviews badge counts (3, sent together) still run on every page so the badge is never out of date. Sidebar links still prefetch, as PR #26 chose and `tests/components/hr-prefetch.test.tsx` pins; each prefetch runs the HR layout's sign-in check.
- Tests: `tests/integration/postgres-hr-setup.test.ts` logs every query and fails if the page frame, Office and QR, Policies, Departments or HR and IT team send more than now, or if Office and QR looks the office up first; it also pins what each shows.

### `fix/setup-hardening`: Office and QR and Policies failed after a deploy
- Cause: migration `0003_office_networks` reached production after the code that reads `office.allowed_networks`. Every office read loaded all columns, so Office and QR, Policies, saving the office, adding checkpoints and new policy drafts all failed (reproduced on a database migrated to 0002: "Something went wrong" and 500s), while other pages worked and `/api/v1/health/ready` still said ready.
- Office reads in `src/modules/offices` now name their columns. Only the Wi-Fi list reads `allowed_networks`; without the column, Office and QR still loads and says "The database needs an update. Tell IT.", and changing the list answers 503 `SCHEMA_BEHIND`. Any other missing column or table gives the same 503 from `errorResponse` and the same notice on both Setup pages (`src/lib/db/schema-errors.ts`).
- `/api/v1/health/ready` now checks `schema` (applied migrations against `EXPECTED_MIGRATIONS` and every mapped column, `src/lib/db/schema-check.ts`) and validates the QR keys with the same reader as signing (`qrKeysProblem`), not just that the variable is set. It gives a short reason per problem and never a secret. Post-deploy check in `docs/vercel-deployment.md`.
- Missing or unusable QR keys: rotate, rotate all and both print pages answer "QR signing keys are not set up. Tell IT." (503 `QR_KEYS_NOT_SET`) instead of a server error. Rotate all checks the keys first, so it never voids printed posters it cannot replace.
- Policy editor: an empty time or a stored window ending at midnight ("24:00") no longer crashes the page; `validatePolicy` reports the field instead of throwing, and "24:00" is accepted as an end. A start of today or earlier is caught on screen ("Pick a date from tomorrow on."), and a draft made on an earlier day opens on tomorrow. A 400 names the field that failed.
- A published policy whose first day is still ahead was labelled Superseded (or Active when it was the only one). It is now Scheduled, "Starts <date>".
- Tests: `tests/integration/postgres-setup.test.ts` (setup loads, office save, draft save and publish, START_IN_PAST, checkpoint add/rotate/rotate all/print/revoke, missing QR keys, a database without `allowed_networks`), unit tests for the schema check, QR key reasons, policy rules, field messages and the readiness route, component tests for the editor and notices, and `tests/e2e-real/setup.spec.ts`.

### `fix/server-edges`: bad ids, outages and error screens
- A malformed id in a path (`/api/v1/hr/interns/foo`, `/hr/interns/foo`) made Prisma throw on the UUID column: the API answered 500 `INTERNAL_ERROR` (retryable) and pages showed the error screen. `src/lib/http/ids.ts` now checks path ids (`requireIdParam`, `requireOfficeParam` for `default`, `requireVersionParam` for policy versions, which must fit the integer column) after the sign-in check, so the API answers 404 `NOT_FOUND` and a signed-out caller still gets 401. Bad policy versions and scan photo ids answer 404 (were 400). Pages check in the database branch of their queries (`src/lib/ui/queries`), because sample-data ids are not UUIDs, and then show "Page not found". `tests/unit/route-ids.test.ts` fails for a new `[id]` route without the check.
- Any error from the Better Auth session lookup counted as "signed out", so a database outage sent everyone to sign-in. Only no session (null) or a Better Auth 401 means signed out now; other errors reach the error page, and API routes answer 500 `INTERNAL_ERROR` (retryable). The intern page guard also sent database errors to sign-in; it now does that only for an account with no internship.
- 429 answers now send `Retry-After` (whole seconds, same wait as `details.retryAfterSeconds`), set in `errorResponse`.
- New `global-error.tsx` (when the root layout fails) and error screens inside the HR and intern layouts with a link back to Overview or Home. The HR sidebar is drawn by each page, so it is not on the error screen. All error screens show "Reference" plus the first 8 characters of `error.digest` (matches the server log) and Try again (`retry`, which reloads the page data in Next.js 16).

### `perf/photo-reads`: screens read scan photos they did not show
- Selfies and poster photos are stored as base64 inside `attendance_scan.location_evidence` (up to about 100 kB each). The session drawer, the correction review, the scan save (previous scan's location, and every saved scan row sent back by the insert) and Mark checked read the whole column, photos included, though they use only a few small fields. Opening a drawer or a review with a few photo scans moved several hundred kB from the database each time.
- They now read only the fields they show: `readScanEvidenceSummaries` in `src/modules/attendance/scan-evidence.ts` returns distance, accuracy, radius, selfie hash and whether each photo is there. Inserts and updates on scans return only the id.
- The photo route reads only the photo asked for, and browsers keep it for 5 minutes (`private, max-age=300`) instead of an hour, so a photo removed by retention or an intern delete stops showing soon.
- The intern profile and review pages load their data once per request (React `cache()`); the page title used to load it a second time.
- Tests: `tests/integration/postgres-photo-reads.test.ts` logs every query and fails if the drawer, review, scan save or photo route reads the whole column, and checks the screens show the same values as before.

### `fix/hours-and-workdays`: hours, workdays and small fixes from a live QA
- Overview Hours progress treated a missing end date as today: an intern with no end date showed "End date" today and a pace like "−486h", and was listed under Behind pace and Finishing soon. Such interns now have no end date and no pace, and are left out of both lists (`paceDeltaMinutes`, `behindPaceRows`, `finishingSoonRows` in `src/lib/ui/hours.ts`).
- DTR and History counted workdays before the internship start (an intern who started Dec 7 had "1 of 7 workdays" and "No attendance" rows for Dec 1–4). Counts and empty rows now run from the later of the range start and the internship start, to the earliest of the range end, the internship end and today (`countedRange` / `workdaysSoFar` in `src/lib/ui/dtr.ts`). The department DTR still counts the whole range.
- The intern profile said pending corrections "could add 0h 00m". It now adds up what approving each open request would add, worked out the way approval does it (`correctionCreditGain` in `src/modules/attendance/credit.ts`).
- A policy published for a later date showed (timeline hours, policy label) before its start. "The policy in effect" is now one rule, `policyInEffectWhere` / `pickPolicyInEffect` in `src/lib/db/policy-in-effect.ts`, used by the office cache (still 60 s, so it changes within a minute of the start), workdays, the intern home and the intern profile.
- Scan said "No Time in yet" after a finished day; it now shows Complete, like Home (`internTodayStatus` in `src/lib/ui/status.ts`).
- Needs you showed only "Proposes Time out 17:00" for a request with both times; it now says "Proposes 09:00–17:00" (`hrProposalLabel`).
- The intern profile said "Rejected scans" in a stat and "Refused scans" in the list; both say "Refused scans" now.
- `?limit=abc` on `GET /api/v1/me/attendance` gave a server error; the limit is now read by `pageLimit` (`src/lib/http/page-limit.ts`): 50 by default, 1–200.
- Tests: `tests/integration/postgres-hours-workdays.test.ts`, `tests/unit/hours-and-workdays.test.ts`, and additions to the office cache, overview and profile tests.

### `feat/office-network-check`: office Wi-Fi check, flagged scans for HR
- New migration `0003_office_networks` (merged in PR #22): adds `office.allowed_networks`, empty by default so nothing changes until HR sets it.
- Setup → Office and QR has an **Office Wi-Fi** list (addresses or ranges, at least /16 for IPv4 and /48 for IPv6) and an **Add this network** button with the address HR is on. The audit entry `office.settings_updated` records the networks and whether the pin moved (never the coordinates).
- An accepted scan from any other address still counts, but gets `offNetwork`. A scan accepted after refused tries the same office day gets `triesBeforeSuccess`. These, a shared phone and identical coordinates set `needsHrCheck`; the scan then shows in Needs you and the Reviews count (last 14 days) until HR presses **Mark checked** (`POST /api/v1/hr/scans/[id]/checked`, permission `review_scan_flags`, HR only, audited as `attendance.scan_flag_checked`).
- The client address is read in one place, `src/lib/http/client-ip.ts`; matching is `src/lib/geo/office-network.ts` (Node's `BlockList`, no new dependency).
- Tests: `tests/integration/postgres-office-network.test.ts`, unit tests for the matcher and address reader, component tests for the form, drawer and Needs you row, and a real-mode test (scan on another network → Needs you → Mark checked).

### `fix/scan-validation-gaps`: scan checks and what HR sees
- Two saves racing with one scan attempt (intent) were both processed, and each stored a scan row. The intent is now read again after the internship lock, so the second gets `INTENT_CONSUMED`.
- A Time in saved just after the internship ended (scan before midnight, save after) was accepted. The end date is now checked again at save. The save also re-checks that the poster belongs to the intern's office.
- The intern profile labelled every refused scan "Outside office area", and hid the count for interns with no sessions yet. It now lists the last 10 refused scans with the real reason, distance and accuracy (`scanRefusalLabel` in `src/lib/ui/scan-flags.ts`), and the correction review shows the reason too. Scan warnings are built in the same file.
- The "outside" screen told the intern "Nothing was sent to HR", but the photos and location are kept. It now says "HR can see this attempt."
- Office radius and accuracy limits live only in `src/lib/ui/office-limits.ts`; the seed now checks them too (a typo like 6000 m used to be stored).
- New tests: `tests/integration/postgres-scan-validation.test.ts` (outside, edge, intent rules, poster changes, end date, profile reasons) and a real-mode scan from 2 km away.

### `it-role`: IT role
- New role `IT` (migration `0002_it_role`). IT sees every HR page, report, export and the audit log, and manages accounts: add interns, send setup and reset links, sign out, disable, delete interns, and manage HR accounts. IT cannot review corrections, ask for corrections, change offices, QR posters, policies or departments, edit internships, or see scan photos.
- Who can do what lives only in `src/lib/auth/permissions.ts` (`can(role, action)`). Routes use `requireApiCan(request, action)`, pages `requirePageStaff`, and screens hide what the `allow` map from `getHrShell` says no to. `tests/unit/route-permissions.test.ts` pins each staff route to its permission.
- Only IT manages IT accounts, so HR cannot switch off the people who watch over HR. HR may invite the first IT account while none is active. Neither HR nor IT can disable its own last active account.
- IT cannot comment on correction requests (`addCorrectionComment`).

### `delete-intern`: HR can delete an intern
- New: "Delete intern" on the intern profile (`account-actions.tsx`), confirmed by typing the intern's name. `deleteIntern` in `src/modules/accounts/index.ts` removes, in one transaction, the account, sign-ins, setup links, internships, scans (with selfies), sessions, corrections with their reviews, comments and assessments. Most links are `ON DELETE RESTRICT`, so it deletes children first; a new table that points at an internship or a user must be added there.
- The audit log keeps one `intern.deleted` entry (name and counts, no email). Rows the intern wrote themselves show "Deleted intern" instead of "System", and records that no longer exist have no link.
- The delete also removes the intern's email addresses from audit rows about them or by them (an email correction keeps both); other people's rows are never touched. It runs with a 30 s limit; a timeout says "Try again" and removes nothing. It locks the intern, their internships, sessions and corrections first, so a scan sent during the delete waits and then fails instead of breaking the delete; anything that still slips past gives "Try deleting again" (409 `INTERN_BUSY`), never a server error.

### `dtr-periods`: DTR opens on this month so far
- The DTR page opened on the last finished half-month, so HR never saw today's hours without picking dates. It now opens on "This month so far" (1st to today, office time zone). The other choices are "Whole month", "Last month" and "Custom"; the 1st–15th and 16th–end buttons are gone, and old links with them open as Custom with the same dates. Presets are worked out from today on the server (`parseDtrScope` in `src/lib/ui/dtr.ts`), so the CSV link always matches the screen.
- "of N workdays" counted days after today. It now counts only up to today (`workdaysSoFar`) and says "so far" when the range runs past today.

### `try-nextjs-16`: link clicks that sometimes did nothing (Next.js 16 upgrade)
- Next.js 15.5.29's client navigation sometimes fetched a page but never showed it. Measured with a loop that opens the review queue and clicks a review link at once: Next.js 15 lost 2 of 200 clicks; Next.js 16.5.0 lost 0 of 600.
- Upgrade notes: `next lint` is gone (`npm run lint` is now `eslint .` with `eslint.config.mjs`, ESLint 9); `revalidateTag` needs a second argument (`{ expire: 0 }` keeps the immediate expiry); builds use Turbopack; Next.js updated `tsconfig.json`. New React hooks rules (`set-state-in-effect`, `refs`) started as warnings; they are errors since `fix/eslint-next16-clean`.
- This also clears the `postcss` advisory that came with Next.js 15.

### `fix-qa-findings`: three issues found by Claude QA
- After an intern replied to HR's question, the request page kept "Reply needed" until reloaded: `correction-thread.tsx` only added the message locally. It now calls `router.refresh()` after a reply, so the status comes from the server again.
- Pages with a back link (correction detail, new correction) had no Sign out button. The back header in `intern-shell.tsx` now has one.
- An internship with no end date showed "Ends <today>" on the intern home: `getInternHomeData` fell back to today. It now returns no end date and the line is hidden.

### `fix-qr-readability`: some QR posters could not be read
- The scan page decoded with `@zxing/library`, which misses some perfectly printed codes, more often when the code is large in the frame (about 1 in 10 at close range in a synthetic test with blur and noise; "Dimensions could be not found"). It now decodes with zxing-wasm (zxing-cpp; 0 misses in the same test) through `src/lib/qr/frame-reader.ts`. The WebAssembly file is copied to `public/vendor/zxing/` by `scripts/copy-zxing-wasm.mjs` (not loaded from a CDN), and the CSP allows `'wasm-unsafe-eval'`. If it cannot load (old browsers), `src/lib/device/qr-camera.ts` falls back to `@zxing/browser`.
- The real-mode scan tests now use posters as signed, with no retry. `tests/unit/qr-frame-reader.test.ts` proves the new decoder reads codes the old one misses (a browser test cannot reliably find such a poster: see lessons).

### `fix-claude-qa-sandbox`: Claude QA could not start its browser
- Nightly Claude QA could not start its browser ("No usable sandbox!": Ubuntu 24.04 runners block unprivileged user namespaces) and still passed with an empty findings list. The job now sets `kernel.apparmor_restrict_unprivileged_userns=0` (sandbox stays on), checks Chromium starts before Claude runs, and fails if the browser is blocked.

### `fix-timeline-hours`: timelines always showed 08:00–19:00
- `src/lib/db/cache.ts` read `workStart`/`workEnd`, which policies never store. It now reads the published policy's first work window with `policyToUiRules`, the same converter as the policy screen, and falls back to 08:00–19:00 only when no policy is published or it cannot be read.

### `fix-account-bugs`: invite emails, reset audit, sign-in wording
- Adding an intern or inviting HR recorded "link sent" before the email was tried, and re-adding a pending intern deleted their old link first. Invites now go through `sendReplacementSetupLink` like resends: the link counts as sent only after the email goes out, a failed email removes the unsent link and keeps any older one. Pending people with no sent link show "Link not sent" with Resend on the interns and HR team pages.
- A password set from a reset link is now audited as `account.password_changed` ("set a new password from a reset link"), not as setup.
- The sign-in page now says to ask HR for a password reset link.

### `fix-self-host-fonts`: builds failed when Google Fonts did not answer
- CI on `main` failed once because `next/font/google` got a bad reply while downloading fonts ("Cannot read properties of null (reading '1')" in `next/font`). Open Sans and Oswald now live in `src/app/fonts` (with their licences) and load through `next/font/local`. A lint rule refuses `next/font/google`.

### PR #11: a poster read on the camera's first frame was lost
- `scanReducer` accepted `decoded` only once the camera was `ready`. If the phone already pointed at the poster, the decoder read it first, the code was dropped and the decoder (one read only) stopped, leaving a black preview. A decode while `starting` now goes straight to checking; the late `camera-ready` is ignored. The real-mode test is no longer `test.fixme`.

### PR #6: flaky correction test (`fix-real-mode-review-test`)
- The real-mode correction test timed out on `main` because HR's click on the review link never navigated (Next.js bug above). The test now checks the link's address and opens it with a full page load. App code unchanged.

### PR #5: automated QA (`qa-automation`)
- Added checks on every PR, real-mode browser tests, Claude PR review and nightly Claude QA. See `docs/qa-automation.md`.
- Real-mode scan test was flaky because some posters were unreadable (fixed in `fix-qr-readability`); the fixture then picked a readable poster. App code unchanged.

### PR #4: password links
- Reset links showed first-time "Welcome" wording. `getSetupLinkByToken` now returns `purpose: "reset" | "setup"` (reset when the user is ACTIVE).
- A failed email killed the person's previous link. Resend and reset now send first and only then retire older links (`sendReplacementSetupLink`); a failed send removes the unsent token and records nothing.
- If automatic sign-in failed after saving a password, the person landed signed out (or got a 500 after the password was saved). The route now returns `signedIn: false` and redirects to `/sign-in?notice=password-saved`.

### PR #3: password length mismatch
- The screen accepted 8 characters, the server required 10, and the refusal showed as "Couldn't save. Check your connection". 10 is now the single minimum in `src/lib/ui/password.ts`, imported by the route and `src/lib/auth.ts`.
- Set-password errors are now distinct: too short, too many tries, server error, no connection.

### PR #2: pilot readiness
- **Production safety:** mock mode can never turn on in production; scan photos are purged after `PHOTO_RETENTION_DAYS` (60 in production); `npm run prisma:deploy`; Python mailer removed.
- **Scanning:** order is code, selfie, location, save; a real selfie is required (no placeholder with a real camera); intent lifetime 180 s; server time returned with the intent; Time in refused outside internship dates or while an earlier day is still open (`PREVIOUS_SESSION_OPEN`); Time out overlap returns 409 `SESSION_OVERLAP` instead of 500.
- **Accounts and privacy:** password reset links; HR can correct intern name and email; failed emails are reported (`emailSent`, 502 `MAIL_DELIVERY_FAILED`); `/update-user` disabled; completed interns get read-only history; public `/privacy` notice accepted at intern setup and recorded in the audit log.
- **Corrections:** session must match the date (`SESSION_MISMATCH`); future times refused (`TIME_IN_FUTURE`); approval checks overlap with an open session on the same date; History lists workdays with no records; advisory reading runs right after a request.
- **Offices:** print pages and detail metadata require HR; expired posters cannot be printed; new policies start at office-local midnight.
- **Reports and audit:** days with an unfinished session show "Partly pending"; workdays follow the policy; audit date filters use office days, filter before paging, and exports refuse more than 10,000 rows.
- **Found by new tests:** a Time in and out in the same second crashed the credit engine; the internship edit dialog validated unchanged fields.

## Lessons (things that caused bugs here)

- **Rewording the UI breaks browser tests.** When labels change, search `tests/` (`e2e`, `e2e-real`, `integration`) for the old text, and run the real-mode and database tests before merging. Use exact or role-and-level locators where one label is part of another.
- **What the phone sends is a claim, not proof.** Location, its timestamp and the photo checks are all reported by the phone. Treat them as help for honest phones; anything meant to stop cheating needs something the phone cannot fake.
- **Read a row again after taking the lock.** A value read before `FOR UPDATE` may be out of date once the lock is held (the scan intent race).
- **One source of truth for rules shared by screen and server.** Password lengths live only in `src/lib/ui/password.ts`.
- **Never report an unknown server error as a connection problem.** Client requests go through `src/lib/http/client-fetch.ts`: "network" there means no reply arrived, a timeout is its own message, and any reply gets a server message with a reference. Do not add another `fetch` wrapper.
- **Sample-data tests do not exercise the real routes.** `npm run test:e2e` uses mock APIs. Anything touching auth, scanning or the database needs a test in `tests/e2e-real/` (`npm run test:e2e:real`).
- **Prisma loads `.env`.** Integration tests must override every value they rely on (for example clear `QR_SIGNING_KEYS_JSON`), or the developer's keyring wins.
- **The database exclusion constraint ignores open sessions.** Overlap checks involving an open session must be done in code, and only for the same date.
- **Replace a link only after the email is sent.**
- **Chromium's fake GPS keeps the time it was set.** Set the location after the scan starts (once the selfie screen shows), in sample-data tests too: the phone ignores readings from before the scan, and the server answers `LOCATION_PRE_INTENT` to them.
- **One cold high-accuracy location request is not enough on iPhones.** Start watching early, accept only readings newer than the scan, and fall back to normal accuracy before giving up.
- **Browser tests should follow a `next/link` with `page.goto(href)`, not a click**, unless client navigation is what is being tested (a Next.js 15 bug lost some clicks; fixed by Next.js 16).
- **Playwright MCP keeps Chromium's sandbox on; Playwright Test turns it off.** On Ubuntu 24.04 runners the MCP browser needs `kernel.apparmor_restrict_unprivileged_userns=0`. An empty QA report only means "clean" if the browser started.
- **Posters signed seconds apart are near-identical.** Retrying a QR test by signing a new poster is not an independent try; vary the drawing instead.
- **zxing-js misses large, sharp QR codes.** A crisp synthetic frame is not proof that a code is unreadable on a phone; test decoders on camera-like frames.
- **Roles: check `can(role, action)` from `src/lib/auth/permissions.ts`, never `role === "HR"`.** A third role (IT) found every place that assumed only intern or HR.
- **Prisma reads `DIRECT_URL` from `.env` for migrations.** When migrating a throwaway database, set both `DATABASE_URL` and `DIRECT_URL`, or `prisma migrate deploy` runs against the database in `.env`.
- **Departments are cached for 60 s in `.next/cache`.** Clear it between local real-mode runs on a recreated database.
- **Windows:** `vercel link` overwrites `.env.local`; some generated paths exceed the default path length.
- **Wait for the page's scripts before typing in a browser test.** `fill()` on a server-rendered field before React has loaded can leave a mangled value (we saw "03.0.113.7" for "203.0.113.7"). Retry the action with `expect(...).toPass()`, or change settings through the API.
- **A missing end date is not today.** Internships may have no end date; show nothing and skip pace, never fall back to today.
- **Clamp date ranges to the internship.** Days before the start or after the end are not missed workdays.
- **"Published" is not "in effect".** A policy can be published for a later date. Pick the policy with `policyInEffectWhere` / `pickPolicyInEffect`, never just the highest published version.
- **Don't `include` or return whole `attendance_scan` rows.** `location_evidence` holds the base64 photos. Use `select` without it, read the JSON fields you need with raw SQL (`location_evidence->'distanceMeters'`), and add `select: { id: true }` to scan creates and updates.
- **A malformed id is "not found", not a database error.** Check path ids with `src/lib/http/ids.ts` before they reach Prisma, after the sign-in check.
- **Only a missing or invalid session means signed out.** Pass other errors on, or an outage looks like being signed out.
- **Apply migrations before the code deploys, then check `/api/v1/health/ready`.** Prisma reads every column unless told otherwise, so one missing column breaks every page that reads that table. Name the columns (`select`) on reads that must survive a lagging migration, and add each new migration folder to `EXPECTED_MIGRATIONS` (a unit test fails until you do).
- **Check that a setting works, not that it is set.** The readiness check said QR keys were fine while signing failed; it now uses the same reader as signing.
- **Validation must not throw.** `validatePolicy` ran during render and threw on an empty time, taking the editor down with it.
- **Never write coordinates to the audit log.** `redactAuditValues` strips latitude and longitude keys; record that the pin moved instead.
- **Neon is slow per query, not per row.** Each Prisma `include` level is a separate query; on hot pages, join in one query and read only what is shown. Keep a query-count test (`tests/integration/postgres-hr-overview.test.ts`) next to such a change.
- **A cached value needs every write that changes it to clear its tag.** Credited hours change on a saved scan and a correction decision; a new kind of write must call `invalidateHoursCache()`.
