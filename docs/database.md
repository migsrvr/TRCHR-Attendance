# Database

Last updated: 2026-12-17.

TRCHR keeps all its data in one PostgreSQL database, reached through Prisma 6 (`prisma/schema.prisma`). This page says which databases exist, what each is for, and how to work with them safely.

**The repository is public.** Never write a database URL, password or host into the repository, an issue or a pull request.

## 1. Which databases exist

| Database | Where | Used by | What's in it |
| --- | --- | --- | --- |
| **Production** | Neon project **`trchr-attendance`**, branch `main`, database `neondb` (us-east-2) | The live site, https://trchr-attendance.vercel.app | Real accounts and attendance. Treat as live. |
| **Old project (not used)** | Neon project **`TopRealty Intern Attendance`**, branch `production`, database `neondb` | Nothing live. Used by a developer's laptop `.env` until December 2026. | Test HR and intern accounts and holidays. No attendance. See section 6. |
| **CI test databases** | A `postgres:17` container inside each GitHub Actions run (`trchr_test`, `trchr_e2e`) | `ci.yml` (database tests and real-mode browser tests) | Created and thrown away on every run. |
| **Local test databases** | Your own PostgreSQL (for example `trchr_test`, `trchr_e2e` on `localhost`) | `npm run test:integration`, `npm run test:e2e:real` | Throwaway. The tests leave rows behind and purge photos across the whole database. |
| **Sample data (no database)** | In memory | `npm run dev` with no `DATABASE_URL`, or `USE_MOCK_APIS=1`; `npm run test:e2e` | Fixed sample data from `src/lib/ui/fixtures`. |

**Which one is live?** Open `/api/v1/health/ready` on the live site. It checks the database the site really uses. If it says `ready`, that database has every migration.

## 2. Connection settings

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | What the app uses. On Neon, the **pooled** URL (host contains `-pooler`). |
| `DIRECT_URL` | What Prisma uses for migrations. On Neon, the **direct** URL (no `-pooler`). Locally it can equal `DATABASE_URL`. |
| `TEST_DATABASE_URL` | Throwaway database for `npm run test:integration`. |
| `E2E_REAL_DATABASE_URL` | Throwaway database for `npm run test:e2e:real`. |
| `BACKUP_DATABASE_URL` | Direct production URL, set only in the window that runs `scripts/backup-db.ps1`. |

Production values live only in Vercel's environment settings. Your laptop's `.env` should point at a **development** database, never production (see section 6 for why).

**Prisma loads `.env` on its own.** Any command you run with another URL in mind must set both `DATABASE_URL` and `DIRECT_URL` in that shell. Otherwise `prisma migrate deploy` uses the database in `.env`.

With the Neon CLI (`neonctl`), get a URL without writing it down:

```bash
neonctl connection-string --project-id <project id> --database-name neondb            # direct
neonctl connection-string --project-id <project id> --database-name neondb --pooled   # pooled
```

## 3. Tables

| Area | Tables |
| --- | --- |
| Sign-in (Better Auth) | `user`, `session`, `account`, `verification` |
| Organisation | `department`, `office`, `holiday`, `internship`, `internship_assignment` |
| Rules and posters | `attendance_policy_version`, `qr_checkpoint` |
| Attendance | `scan_intent`, `scan_receipt`, `attendance_scan`, `attendance_session` |
| Corrections | `correction_request`, `correction_comment`, `hr_review`, `attendance_revision`, `jev_assessment`, `review_job` |
| Audit | `audit_event` |

Things to know:
- **Photos live in the database.** Selfies and poster photos are base64 inside `attendance_scan.location_evidence`. Never `include` or return whole scan rows; read only the fields you need (see `docs/known-issues.md`, Lessons). They are purged after `PHOTO_RETENTION_DAYS` (60 in production).
- **Most links are `ON DELETE RESTRICT`.** Deleting an intern goes through `deleteIntern` in `src/modules/accounts`, which removes children first. A new table that points at an internship or a user must be added there.
- **Rules in the database itself** (migration `0001_init_constraints`): one active internship per intern, one open session, one accepted Time in/Time out per session, one open correction per day, and no overlapping completed sessions. The overlap rule ignores open sessions, so the code checks those.

## 4. Migrations

They are in `prisma/migrations`:

| Migration | What it adds |
| --- | --- |
| `0000_init_schema` | All tables |
| `0001_init_constraints` | Unique and overlap rules (`btree_gist`), checks |
| `0002_it_role` | The IT role |
| `0003_office_networks` | `office.allowed_networks` (office Wi-Fi list) |
| `0004_query_indexes` | Indexes for hot pages |
| `0005_policy_session_index` | Index on `attendance_session.policy_version_id` |
| `0006_office_holidays` | `holiday` table and `HolidayType` |

**Order matters:** apply a migration to production **before** merging the code that needs it, then check `/api/v1/health/ready`. Ask the owner first.

1. Set both URLs to the production **direct** URL in one shell only:
   ```bash
   URL=$(neonctl connection-string --project-id <production project id> --database-name neondb)
   DATABASE_URL="$URL" DIRECT_URL="$URL" npx prisma migrate status   # what is missing
   DATABASE_URL="$URL" DIRECT_URL="$URL" npx prisma migrate deploy   # apply
   ```
2. Open `/api/v1/health/ready` on the live site. It must say `ready`, with no `schema` problem.
3. Add a new migration folder to `EXPECTED_MIGRATIONS` in `src/lib/db/schema-check.ts`. A unit test fails until you do.

Never run `prisma migrate dev` or `prisma migrate reset` against Neon. They can drop data.

## 5. Test databases

**In CI** nothing needs setting up: each run starts PostgreSQL 17, migrates it and throws it away.

**On your laptop** you need a local PostgreSQL (16 or newer). Create two empty databases, then in one shell:

```powershell
$env:DATABASE_URL = "postgresql://postgres:<password>@localhost:5432/trchr_test?schema=public"
$env:DIRECT_URL = $env:DATABASE_URL
$env:TEST_DATABASE_URL = $env:DATABASE_URL
npx prisma migrate deploy
npm run test:integration

$env:E2E_REAL_DATABASE_URL = "postgresql://postgres:<password>@localhost:5432/trchr_e2e?schema=public"
npm run test:e2e:real
```

Never point a test variable at Neon production. The tests delete photos across the whole database.

## 6. The old Neon project

On 2026-12-10, migration `0006_office_holidays` was applied to the old project (`TopRealty Intern Attendance`) instead of production (`trchr-attendance`), most likely because a laptop `.env` pointed at the old one. The live site carried on without the `holiday` table (it treats a missing table as "no holidays"), and `/api/v1/health/ready` said `degraded`. It was applied to production on 2026-12-17.

What the old project holds (checked 2026-12-17): 1 HR and 1 intern test account, 1 office, 34 holidays, 7 audit entries, no attendance. Nothing on the live site depends on it.

**Recommendation:** pick one of these and stop using it as "production":
- **Delete it** in the Neon console if you no longer need a cloud development database. Take a backup first if you want to keep the test setup.
- **Or rename it** to something like `trchr-dev` and use it only as the development database in your `.env`, so its name no longer sounds like the live one.

## 7. Backups

Weekly, with `scripts/backup-db.ps1` and the **direct** production URL in `BACKUP_DATABASE_URL`. Files go outside the project (`TRCHR-backups` in your user folder) and the newest 4 are kept. Backups hold intern photos and personal details: never commit them. Neon Free also keeps a 6-hour rewind.

How to restore, and the restore rehearsal: `docs/vercel-deployment.md`, section 8. A real restore has not been rehearsed yet.
