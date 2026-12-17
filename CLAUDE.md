# TRCHR: notes for coding agents

Intern attendance app for Top Realty: QR scan with selfie and location, hour credit, corrections, HR reviews and reports. Roles: intern, HR, and IT (reads every HR page and manages accounts). Next.js 16 (App Router), React 19, TypeScript, Prisma 6 on PostgreSQL, Better Auth, nodemailer, Vitest, Playwright.

## Read first

@docs/known-issues.md

Other references: `CONTEXT.md` (domain glossary), `docs/hr-guide/README.md` (HR user guide), `docs/handoff.md` (open work), `docs/project-status.md`, `docs/database.md` (which database is which, migrations), `docs/vercel-deployment.md`, `docs/environment-and-apis.md`, `docs/qa-automation.md`, `docs/mobile-testing.md`.

## Rules

- **The repository is public.** Never commit secrets, database URLs, real office coordinates, staff or intern details, or backup files.
- **Merging into `main` deploys to production** (Vercel project `trchr-attendance`, https://trchr-attendance.vercel.app). Work on a branch and open a pull request; the owner merges.
- **Schema changes:** apply the migration to the production database before the code that needs it is merged. Ask the owner first.
- **Never touch production data or read secrets without asking.** That includes `.env`, `.env.local` and the owner's production settings file outside the repo.
- **Write a failing test first**, then the fix. For auth, scanning or database behaviour, add or extend a real-mode test in `tests/e2e-real/`.
- **Keep shared rules in one place** (see Lessons in `docs/known-issues.md`). Who may do what is only in `src/lib/auth/permissions.ts`.
- Plain, short wording in UI text and docs.

## Commands

| Command | What it does |
| --- | --- |
| `npm run typecheck`, `npm run lint` | Types and lint |
| `npm test` | Unit and component tests (database tests skip without `TEST_DATABASE_URL`) |
| `npm run test:integration` | Database tests; needs a throwaway `TEST_DATABASE_URL` |
| `npm run test:e2e` | Browser tests on sample data |
| `npm run test:e2e:real` | Browser tests on a real database with a test inbox (see `docs/qa-automation.md`) |
| `npm run test:local` | Unit, database and real-mode tests on a throwaway Docker PostgreSQL (`compose.test.yml`); keeps only a summary in `test-summaries/` when all pass |
| `npm run build` | Production build |
| `npm run prisma:deploy` | Apply migrations to the configured database |

GitHub Actions runs all of these on every pull request.
