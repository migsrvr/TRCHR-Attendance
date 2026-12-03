# Vercel Deployment Guide

How to run the pilot on **Vercel** with **Neon PostgreSQL**. Nothing here has been deployed yet.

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

## 2. Decide first

- **Plan:** Vercel Hobby is for non-commercial use only. Use Pro, or get Vercel Support's written OK.
- **Cron:** [vercel.json](../vercel.json) runs once a day, region `cle1` (next to Neon `us-east-2`).
- **Data location:** database and functions are in the US. The privacy notice says so; the company should approve that.
- **Database size:** photos grow the database. Watch the Neon storage limit during the pilot.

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
| `PHOTO_RETENTION_DAYS` | No | Default `90`. Use HR's agreed period. An invalid value deletes nothing |
| `TYPESAFE_JEV_API_KEY`, `JEV_MODE` | No | Leave the key blank, or set `JEV_MODE=stub` |

`USE_MOCK_APIS` has no effect in production. `BOOTSTRAP_*` is only read by the seed script and does not belong in Vercel.

**Preview deployments:** do not give them the production database or secrets.

## 5. Deploy steps

1. Merge the finished branch into the branch Vercel deploys from.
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
6. Deploy, then open `/api/v1/health/ready` and expect HTTP 200 with `"status": "ready"`.

Run migrations yourself rather than in the Vercel build, so a build can never change the production database.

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
- [ ] Restore a database backup into a separate branch at least once.
- [ ] Keep the current Google Forms process running in parallel until the records agree.
