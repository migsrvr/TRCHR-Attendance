# Automated QA

Four layers check every change before it can reach the live site. None of them
touches the live site or its database: each run makes its own throwaway
PostgreSQL database and a test email inbox inside GitHub Actions.

| Layer | Workflow | Runs when | Needs |
| --- | --- | --- | --- |
| 1. Automatic checks | `.github/workflows/ci.yml` | every pull request, every push to `main` | nothing |
| 2. Real-mode browser tests | `.github/workflows/ci.yml` (job `e2e-real`) | same | nothing |
| 3. Claude reviews the pull request | `.github/workflows/claude-review.yml` | pull requests opened from this repository (not forks) | Claude secret |
| 4. Claude explores the app (experimental) | `.github/workflows/claude-qa.yml` | on demand (a nightly 03:00 Manila schedule is set, but has not run yet; see below) | Claude secret |

## What each layer does

**1. Automatic checks** (parallel jobs, Node 24):

- `checks`: `npm run typecheck`, `npm run lint`, `npx vitest run`.
- `database`: PostgreSQL 17, `npm run prisma:deploy`, `npm run test:integration`.
- `e2e-sample`: the Playwright suite in `tests/e2e` against sample data (`USE_MOCK_APIS=1`).
- `build`: `npm run build` with a dummy database address.

**2. Real-mode browser tests** (`tests/e2e-real`, `playwright.real.config.ts`):
the production build (`next build` + `next start`) with real sign-in, a migrated
and seeded throwaway database, email sent through the normal SMTP path to a
test inbox, and Chromium's fake camera and a fixed location at the office pin.
Secrets are generated for each run. The tests cover:

- signed-out visitors are sent to sign-in, and HR APIs refuse them;
- HR invites an intern; the email arrives; a 9-character password is refused
  on screen and by the server; 10 characters saves and signs in;
- HR sends a reset link; the page uses reset wording; only the new password works;
- Time in and Time out through the real scan route, reading the poster from
  the HR print page with the app's own QR decoder, and a real selfie frame;
- an intern files a correction, HR approves it, and the DTR shows 7h 00m;
- a poster already in view when the camera opens is read (the first-frame bug
  fixed in PR #11).

Run it locally with Docker Desktop open (see "Running database tests on your laptop" below):

```bash
npm run test:e2e:real:local
```

Or against any empty local database you run yourself:

```bash
E2E_REAL_DATABASE_URL="postgresql://postgres@127.0.0.1:5432/trchr_e2e?schema=public" npm run test:e2e:real
```

The global setup refuses a database that is not on this machine. It builds the
app first (set `E2E_REAL_SKIP_BUILD=1` to reuse the last build) and serves it on
port 3200; the test inbox uses ports 2525 (SMTP) and 2526 (HTTP). To click
around the same setup yourself, run `npm run qa:serve` with the same variable;
HR signs in as `hr.e2e@example.test` / `E2e-only-hr-password`, and emails are
at `http://127.0.0.1:2526/messages`.

**3. Claude review**: Claude reads the diff with the instructions in
`.github/claude/review.md` and posts one comment: bugs, security, data loss,
screen/server mismatches. It can only read code and comment (no edits, no
pushes). Fork pull requests and draft pull requests are skipped, and there is
no `@claude` trigger, so nobody outside the repository can spend the credit.

**4. Claude QA (experimental)**: the same real-mode setup, seeded by running
layer 2, then Claude drives a phone-sized browser through the Playwright MCP
server, following `.github/claude/qa-charter.md`. It writes
`qa-output/findings.json` and `summary.md` (artifact `claude-qa-findings`, kept
30 days). The prompt asks it to test as HR and as an intern and to write its
report by turn 100; the hard limit is `--max-turns 150`, and the action fails a
run that goes past it. The artifact also holds `transcript.json`, Claude's full session
(test data only), because the job log hides it. A second job runs `scripts/qa/file-qa-issues.ts`, which opens at most
5 issues per night labelled `qa-bot`, skipping any finding already filed (open
or closed). Playwright MCP keeps Chromium's sandbox on, so the job first
allows unprivileged user namespaces (`kernel.apparmor_restrict_unprivileged_userns=0`,
blocked by default on Ubuntu 24.04), then checks that Chromium starts with its
sandbox and opens the app. If that check fails, or Claude writes
`qa-output/blocked.md`, the job fails and no issues are filed. Anthropic does not document Playwright MCP inside Actions, so
treat this layer as a trial: if it cannot drive the browser, turn it off, or
change the prompt to have Claude read the latest test results and propose new
Playwright tests instead.

## Running database tests on your laptop

Needs Docker Desktop (WSL 2 engine) and nothing else: no local PostgreSQL.
`compose.test.yml` starts PostgreSQL 17, the same as CI, on `127.0.0.1:5433`, with
its data in memory. `scripts/test-db.mjs` sets every database address itself,
so `.env` is ignored and a run can never reach Neon.

| Command | What it does |
| --- | --- |
| `npm run test:integration:local` | Starts the database, migrates it, runs `tests/integration` |
| `npm run test:e2e:real:local` | Starts the database, runs `tests/e2e-real` (builds the app first) |
| `npm run test:local` | Unit, then database, then real-mode tests; stops at the first failure |
| `npm run test:clean` | Removes test outputs and stops the database |
| `npm run db:test:up` / `db:test:down` | Starts or stops the database by hand |
| `npm run db:test:remove` | Also deletes the `postgres:17` image (about 450 MB) |

After each run a short summary (counts, failures, slowest tests) is written to
`test-summaries/`. It is git-ignored, and only the newest 20 are kept.

- **Passed:** `test-results/`, `playwright-report/`, the real-mode build in
  `.next/` and the database container are removed. Only the summary stays.
- **Failed:** everything is kept so you can look at traces and screenshots.
  Run `npm run test:clean` when done.

## Reading a failure

- Open the failed run on the pull request's **Checks** tab; the job name says
  which layer failed.
- `e2e-sample` and `e2e-real` upload an artifact on failure
  (`e2e-sample-results`, `e2e-real-results`). Download it and open a trace with
  `npx playwright show-trace <path>/trace.zip`, or open
  `playwright-report/e2e-real/index.html`. Real-mode failures also attach the
  phone's last screen, its console, and any failed API response; the app's own
  log is `test-results/e2e-real-logs/app-server.log`.
- A real-mode failure means a real user flow broke. Real-mode tests do not
  retry, so a failure is worth reading, not re-running.
- A `test.fixme` test is a known bug that is not fixed yet; remove the `fixme`
  line once it is fixed.

## Known bugs recorded by tests

None. No test in `tests/e2e-real` is marked `fixme`. The first-frame poster bug
("a poster already in view when the camera opens is read" in
`tests/e2e-real/attendance.spec.ts`) was fixed in PR #11 and the test now runs
normally.

## Status of the nightly Claude QA

The CI, Claude review and Claude QA workflows are all enabled. The nightly
`schedule:` in `claude-qa.yml` has never produced a run yet; every Claude QA run
so far was started by hand (**Run workflow**). Each job step checks for a Claude
credential (`CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY`) and skips with a
notice when neither is set.

## Costs

- GitHub Actions minutes are free for public repositories.
- Layer 3 uses Claude credit on every push to a pull request (one review,
  at most 30 turns).
- Layer 4 uses more per run (at most 150 turns). Scheduled runs pause after
  60 days without repository activity.
- Still manual: real phones (camera, GPS, iPhone Safari), real email providers.
  See `docs/mobile-testing.md`.

## Turning a layer off

Any workflow: GitHub **Actions** tab, pick the workflow, **...** > **Disable
workflow**. Or:

- Layer 1 or 2: delete or comment out the job in `ci.yml`.
- Layer 3: delete `claude-review.yml`, or remove the Claude secret (the job then
  skips with a notice).
- Layer 4: delete `claude-qa.yml`, or remove the `schedule:` lines to keep only
  the manual **Run workflow** button.

## What the owner needs to add

1. A Claude credential as a repository secret (**Settings > Secrets and
   variables > Actions > New repository secret**), never pasted anywhere else:
   run `claude setup-token` and save it as `CLAUDE_CODE_OAUTH_TOKEN`, or save
   an API key as `ANTHROPIC_API_KEY`. Without it, layers 3 and 4 skip.
2. Optional, after this is merged: **Settings > Branches**, add a rule for
   `main` that requires the CI checks (`Typecheck, lint, unit tests`,
   `PostgreSQL integration tests`, `Browser tests (sample data)`,
   `Browser tests (real mode)`, `Production build`) to pass, so a failing pull
   request cannot be merged and deployed.
3. To try layers 3 and 4 once the secret is in: open or update a pull request
   (layer 3), and use **Actions > Claude QA (nightly) > Run workflow** (layer 4).
