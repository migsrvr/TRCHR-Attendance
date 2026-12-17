# Vercel Deployment Guide

How to run the pilot on **Vercel** with **Neon PostgreSQL**. The app is live at https://trchr-attendance.vercel.app (Vercel project `trchr-attendance`) since early December 2026. Vercel deploys from `main`: merging a pull request into `main` deploys it. The old `production` branch is out of date and is not used for deploys.

---

## 1. Architecture

```mermaid
flowchart LR
    Phone["Intern phone (HTTPS)"] -->|"QR + selfie + GPS"| Vercel["Vercel (Next.js)"]
    HR["HR browser"] --> Vercel
    Vercel -->|"DATABASE_URL (pooled)"| Pool["Neon pooler"]
    CLI["Migrate / seed from a laptop"] -->|"DIRECT_URL (direct)"| Direct["Neon database"]
    Vercel -->|"SMTP"| Email["Company mailbox or mail provider"]
    Cron["Vercel Cron, daily"] -->|"CRON_SECRET"| Vercel
    Vercel -->|"optional"| Jev["TypeSafe Jev"]
```

Scan photos are stored in the database. The daily cron (`/api/v1/cron/worker`) deletes photos older than `PHOTO_RETENTION_DAYS`, cleans up expired records and processes any waiting advisory readings. Without `CRON_SECRET` none of that runs.

## 2. Free-tier setup

The pilot uses Vercel Hobby, Neon Free, a free SMTP mailbox and the built-in Jev stub.

**Accepted risk:** [Vercel's Terms](https://vercel.com/legal/terms), Section 4, limit Hobby to personal or non-commercial use and allow Vercel to shut projects down without notice. If the site is removed or paused, interns record time in Google Forms until it is back.

Limits as checked on 2026-12-03 (confirm them again before go-live):

| Service | Limit | What it means here |
| --- | --- | --- |
| Neon Free | 1 GB storage | At 60 days of photos, about 800 MB in the worst case |
| Neon Free | 5 GB transfer a month, then the database is suspended | Backups count against this |
| Neon Free | 100 compute-hours a month | Enough if nothing keeps the database awake |
| Neon Free | 6-hour rewind | Take your own backups (section 8) |
| Vercel Hobby | 100 GB transfer, 4 CPU-hours, 1M function calls | Enough for 20 interns; going over can pause use for up to 30 days |
| Vercel Hobby | Runtime logs kept 1 hour | Look at errors the same hour they happen |

The photo sizes are estimates; no real phone photo has been measured.

Rules to stay within the limits:

- Do not run `npm run worker` or an uptime pinger against production. Both keep the database awake.
- Check Neon storage and transfer once a month.
- Without a Jev key, advisory readings come from a simple stub (the model name ends in `-stub`), not an AI. Tell HR.

Other settings:

- **Cron:** [vercel.json](../vercel.json) runs once a day, region `cle1` (next to Neon `us-east-2`).
- **Data location:** database and functions are in the US. The privacy notice says so; the company should approve that.
- **Public repository:** anyone can read the code. Never commit real secrets, database URLs, the office's real coordinates, staff or intern details, or backup files.

## 3. Services needed

1. Vercel project connected to the Git repository.
2. A **new** Neon production database (PostgreSQL 16+) in `us-east-2`, separate from development. Copy both the pooled URL (host contains `-pooler`) and the direct URL.
3. An SMTP mailbox for invites, password resets and correction requests. The app sends over SMTP only, so a provider needs SMTP credentials.
4. HTTPS, which Vercel provides. A custom domain is optional.
5. A TypeSafe Jev key is optional; without it a built-in stub is used.

## 4. Environment variables

Set these for **Production**. Generate new secrets; do not reuse the development ones.

```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

| Variable | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon pooled URL |
| `DIRECT_URL` | Yes | Neon direct URL (the Prisma schema requires it) |
| `BETTER_AUTH_SECRET` | Yes | New random string, 32+ characters |
| `BETTER_AUTH_URL` | Yes | Exact site URL, no trailing slash |
| `APP_ORIGIN` | Yes | Same as `BETTER_AUTH_URL`; used in emailed links |
| `QR_SIGNING_KEYS_JSON` | Yes | `{"k1":"<new secret>"}` |
| `QR_ACTIVE_KID` | Yes | `k1` |
| `QR_ISSUER` / `QR_AUDIENCE` | Yes | `trchr:office` / `trchr:attendance` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY` | Yes | e.g. port `587` with `starttls`, or `465` with `ssl` |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Yes | Mailbox credentials and sender |
| `CRON_SECRET` | Yes | New random string |
| `PHOTO_RETENTION_DAYS` | Yes | `60` on the free database. Without it the default is `90`. An invalid value deletes nothing |
| `TYPESAFE_JEV_API_KEY`, `JEV_MODE` | No | Leave the key blank, or set `JEV_MODE=stub` |

`USE_MOCK_APIS` has no effect in production. `BOOTSTRAP_*` is only read by the seed script and does not belong in Vercel.

**Preview deployments:** do not give them the production database or secrets.

## 5. Deploy steps

1. Merge the finished branch into `main` (the branch Vercel deploys from). Sign in to Vercel with the GitHub account that owns the repository.
2. Create the Vercel project: framework Next.js, install `npm ci`, build `npm run build`.
3. Add the variables from section 4.
4. From a laptop, with `DATABASE_URL` and `DIRECT_URL` set to the **production** database in that shell only:

   ```powershell
   npm run prisma:deploy
   ```

5. Seed once, using a real HR email address and a strong password in the `BOOTSTRAP_*` values:

   ```powershell
   npx tsx --env-file=<production env file> prisma/seed.ts
   ```

   Delete that env file afterwards. Never commit it.
6. Deploy, then run the post-deploy check below.

Run migrations yourself rather than in the Vercel build, so a build can never change the production database.

### Every deploy: migrations first, then the post-deploy check

1. If the pull request adds a folder under `prisma/migrations`, run `npm run prisma:deploy` against production (step 4) **before** merging. Code that reads a new column fails until the column exists.
2. After Vercel finishes, open `https://trchr-attendance.vercel.app/api/v1/health/ready`. Expect HTTP 200 and `"status": "ready"`. It checks:

   | Check | Not ok means |
   | --- | --- |
   | `database` | The app cannot reach the database. |
   | `schema` | A migration was not applied (`problems.schema` names the missing migrations and columns). Run `npm run prisma:deploy`. |
   | `authSecret` | `BETTER_AUTH_SECRET` is missing or too short. |
   | `qrKeys` | `QR_SIGNING_KEYS_JSON` is missing, is not valid JSON, or has no key of 16+ characters for `QR_ACTIVE_KID`. QR posters cannot be rotated or printed. |

   Any check that is not ok answers HTTP 503 with a short reason under `problems`. It never shows a secret.
3. While the schema is behind, Office and QR shows "The database needs an update. Tell IT." and the API answers 503 `SCHEMA_BEHIND`. Missing QR keys show "QR signing keys are not set up. Tell IT." (503 `QR_KEYS_NOT_SET`).

## 6. Set up the pilot

- [ ] Sign in as HR and create a **second HR account** at `/hr/setup/team`.
- [ ] Set the real office pin, radius, accuracy limit and timezone at `/hr/setup`.
- [ ] Publish the real attendance policy, including workdays.
- [ ] Invite a test intern. Confirm the email arrives (check spam), the link works and the privacy box is required.
- [ ] **Rotate all**, then print the posters from `/hr/setup/qr/print-all`. Development posters will not work in production.
- [ ] Put a monthly reminder in HR's calendar to rotate and reprint.

## 7. Check before relying on it

- [ ] Phone trial at the entrance on an iPhone and an Android phone ([mobile-testing.md](./mobile-testing.md)).
- [ ] HR sees the selfie, poster photo and distance on the record.
- [ ] A correction request gets an advisory reading and can be approved.
- [ ] A password reset link works.
- [ ] The cron run succeeds in the Vercel logs.
- [ ] Take one backup and restore it (section 8).
- [ ] Keep the current Google Forms process running in parallel until the records agree.

## 8. Backups

The free database can only rewind 6 hours. Back up weekly from a company PC that has the PostgreSQL command-line tools installed (same major version as the Neon database, or newer).

```powershell
$env:BACKUP_DATABASE_URL = "<Neon direct URL, not the -pooler one>"
powershell -ExecutionPolicy Bypass -File scriptsackup-db.ps1
```

Files go to `TRCHR-backups` in your user folder, and the newest 4 are kept. Close the window afterwards so the URL does not linger.

- The files contain intern photos and personal data. Keep them off shared and synced folders.
- If the database passes 400 MB (Neon dashboard), back up every two weeks and add `-Keep 2`. This saves transfer and keeps copies to about 4 weeks, as the privacy notice says.
- Old copies are removed only when the script runs. Delete the folder when the pilot ends.

**Restore rehearsal.** Use an empty database in a second, throwaway Neon project, so the production storage limit is not used up. `pg_restore` asks for the password:

```powershell
$env:PGSSLMODE = "require"
pg_restore --no-owner --no-privileges -h <host> -U <user> -d <empty database> <backup file>
```

Compare the number of interns and attendance records with production, then delete the throwaway project.

**Status:** the script is tested against a stand-in for `pg_dump`. A real backup and restore has not been run yet.
